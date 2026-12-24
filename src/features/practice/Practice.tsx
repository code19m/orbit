import { useLocation } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createSignal,
  Match,
  onCleanup,
  onSettled,
  resolve,
  Show,
  Switch,
  untrack,
} from 'solid-js';
import { isUnavailable } from '~/data/errors';
import { newReviewId } from '~/data/reviews';
import type { Card } from '~/data/schemas';
import { retentionFor } from '~/domain/cards';
import { type Exercise, Rating } from '~/domain/model';
import { requeue } from '~/domain/session';
import { SAVE_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { deviceKind } from '~/platform';
import { Button, ButtonLink, EmptyState, RouteLine, Skeleton, Surface, showToast } from '~/ui';
import { createDeck } from './deck';
import { createFreshCards } from './fresh';
import styles from './Practice.module.css';
import { Step } from './Step';
import { Summary } from './Summary';
import {
  again,
  type Graded,
  outcomeOf,
  positionLabel,
  positionText,
  type Turn,
  titleOf,
} from './session';

/** Cards prepared at once: their items are read together. */
const BATCH = 10;
/**
 * More cards are prepared once fewer than this are left in the queue. It is more than a card
 * graded Forgot waits behind (learning-model.md §7), and leaves the read time to finish.
 */
const REFILL_BELOW = 5;

/**
 * Waits, in milliseconds, before each new try of a start when the connection returns. The
 * browser says it is online a moment before Firestore has reconnected, and until then a read
 * from the server fails at once.
 */
const RECONNECT_DELAYS = [1000, 2000, 4000, 8000];

/** Layers above the screen; Escape there closes them. */
const LAYERS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

const NOT_STARTED = 'Could not start the session.';
/** The queue ran out, and the next cards could not be read. */
const NOT_CONTINUED = 'Could not load the next card.';
const NO_CARDS = 'No cards to practise.';

type Phase = 'loading' | 'failed' | 'empty' | 'running' | 'summary';

/**
 * Practice (screens.md §7): shows one card after another until the learner stops, or until
 * every card was shown, then the summary. The address carries the topic (`?topic=`). Which
 * card comes next is the deck's part (deck.ts); this screen keeps the queue filled, stores the
 * grades and shows where the session is.
 */
export function Practice() {
  const app = useApp();
  const location = useLocation();
  // One session for as long as the screen is open, so its topic is read once.
  const topicId = untrack(() => new URLSearchParams(location.search).get('topic') || undefined);
  const fresh = createFreshCards(app, () => topicId);

  const [phase, setPhase] = createSignal<Phase>('loading');
  const [queue, setQueue] = createSignal<readonly Turn[]>([]);
  // Cards graded so far, a card that came back counted again, for the route line.
  const [done, setDone] = createSignal(0);
  // Cards left up to the last one that was due when the session started.
  const [dueAhead, setDueAhead] = createSignal(0);
  const [grades, setGrades] = createSignal<readonly Graded[]>([]);
  const [elapsed, setElapsed] = createSignal(0);
  // The live region starts empty, so that what it says later is announced.
  const [announcing, setAnnouncing] = createSignal(false);

  /** The session. Read by the handlers: a signal shows a new value only after the next flush. */
  const session = {
    id: crypto.randomUUID(),
    device: deviceKind(),
    deck: createDeck({
      store: app.store,
      topicId,
      now: app.now,
      inputs: () =>
        resolve(() => ({
          // The cards to practise now, not this device's copy of an earlier list.
          synced: app.synced(),
          due: app.practice.due(),
          fresh: fresh(),
          newCards: app.settings().session.newCards,
          schedulers: app.practice.schedulers(),
        })),
      // The app-wide new cards: a topic's own come from the server.
      known: () =>
        resolve(() => ({
          due: app.practice.due(),
          fresh: app.practice.fresh(),
          newCards: app.settings().session.newCards,
          schedulers: app.practice.schedulers(),
        })),
      items: app.practice.items,
    }),
    /** The card on the screen, then those that come next. */
    queue: [] as readonly Turn[],
    /** When the first card was shown; undefined before that. */
    startedAt: undefined as number | undefined,
    /** A grade is being worked out; another waits until it is done. */
    grading: false,
    /** The session has ended: after Stop, or when no card is left. */
    stopped: false,
  };
  // The start that runs now. A newer start aborts it, and so do Stop and leaving the screen.
  let run = new AbortController();
  // The run whose queue is being refilled now; one refill runs at a time.
  let refilling: AbortSignal | undefined;
  let gone = false;
  onCleanup(() => {
    gone = true;
    run.abort();
  });
  // A read or write that fails because Firestore cannot reach its server is expected, and the
  // screen already says so. Every other failure is reported, for whoever reads the console,
  // also one that happens offline.
  const report = (error: unknown) => {
    if (!isUnavailable(error)) console.error('Orbit:', error);
  };
  /** Waits before a new try. Once `signal` aborts, it never goes on. */
  const pause = (ms: number, signal: AbortSignal) =>
    new Promise<void>((done) => {
      const timer = setTimeout(done, ms);
      signal.addEventListener('abort', () => clearTimeout(timer));
    });

  /** The queue as it is now. */
  const show = (turns: readonly Turn[]) => {
    session.queue = turns;
    setQueue(turns);
    setDueAhead(session.deck.dueAhead(turns.map((turn) => turn.card)));
  };

  /** Adds cards behind those in the queue; the first ones start the session. */
  const add = (turns: readonly Turn[]) => {
    session.deck.take(turns);
    show([...session.queue, ...turns]);
    session.startedAt ??= app.now().getTime();
    setPhase('running');
  };

  /** Ends the session, once, and shows the summary. Cards not graded stay due. */
  const finish = () => {
    if (session.startedAt === undefined || session.stopped) return;
    session.stopped = true;
    run.abort();
    setElapsed(app.now().getTime() - session.startedAt);
    setPhase('summary');
  };

  /**
   * Fills the queue until it holds enough cards, or no card is left; the first cards show as
   * soon as they are ready. Ends the session when the queue stays empty. Throws when a read
   * fails, and once `signal` aborts.
   */
  const refill = async (signal: AbortSignal) => {
    refilling = signal;
    try {
      while (session.queue.length < REFILL_BELOW) {
        const turns = await session.deck.next(BATCH, session.queue.at(-1)?.card, signal);
        if (turns.length === 0) break;
        add(turns);
      }
      if (session.queue.length > 0) return;
      if (session.startedAt === undefined) setPhase('empty');
      else finish();
    } finally {
      if (refilling === signal) refilling = undefined;
    }
  };

  /** A refill failed. With cards left in the queue, the next card tries again. */
  const failed = (error: unknown) => {
    report(error);
    if (session.queue.length === 0) setPhase('failed');
  };

  /** Shows the next card, and prepares more while the learner practises. */
  const moveOn = (next: readonly Turn[]) => {
    show(next);
    const { signal } = run;
    if (refilling === signal) return;
    refill(signal).catch((error: unknown) => {
      if (!signal.aborted) failed(error);
    });
  };

  /**
   * Opens the session with a card this device keeps, so the learner does not wait for the
   * server. The other cards come behind it, and the card itself is checked meanwhile.
   */
  const open = async (signal: AbortSignal) => {
    const turn = await session.deck.first();
    if (signal.aborted || turn === undefined) return;
    add([turn]);
    session.deck.check(turn).then(
      (now) => {
        // Graded meanwhile: whether the grade counts is for the server to say.
        if (signal.aborted || session.grading || !session.queue.includes(turn)) return;
        if (now === null) {
          session.deck.skip(turn.card);
          const rest = session.queue.filter((each) => each !== turn);
          if (rest.length === 0) {
            // Nothing was practised yet, so the session still has to start.
            session.startedAt = undefined;
            setPhase('loading');
          }
          moveOn(rest);
        } else if (now !== turn) {
          show(session.queue.map((each) => (each === turn ? now : each)));
        }
      },
      (error: unknown) => {
        if (!signal.aborted) report(error);
      },
    );
  };

  /**
   * Starts the session, or goes on with it after a failed read: shows the loading state, then
   * the first card. When a try fails, it tries again after each of the `retries` delays, then
   * says so.
   */
  const start = async (retries: readonly number[] = []) => {
    // A start queued just before the learner left: its lists would never settle.
    if (gone) return;
    run.abort();
    run = new AbortController();
    const { signal } = run;
    setPhase('loading');
    for (let tries = 0; ; tries += 1) {
      try {
        if (session.startedAt === undefined && untrack(app.online)) await open(signal);
        await refill(signal);
        return;
      } catch (error) {
        if (signal.aborted) return;
        const delay = retries[tries];
        if (delay === undefined || session.queue.length > 0) {
          failed(error);
          return;
        }
        await pause(delay, signal);
      }
    }
  };

  // After the first render, outside it: the start waits for data, which a render must not.
  onSettled(() => {
    queueMicrotask(() => {
      setAnnouncing(true);
      void start();
    });
  });

  /**
   * Grades the card on screen and shows the next one at once. The session goes on with the new
   * schedule worked out here, while the grade is saved in the background (ADR 0020).
   */
  const grade = async (turn: Turn, rating: Rating, exercise: Exercise, elapsedMs: number) => {
    if (session.grading || turn !== session.queue[0]) return;
    session.grading = true;
    try {
      const { card } = turn;
      const at = app.now();
      // The learner's memory target for the item's level now, whatever target the card's last
      // review used: a changed target applies from each card's next review (learning-model.md
      // §4). The level is the one the session read with the card's item.
      const retention = retentionFor(turn.level, app.settings().retention);
      const scheduler = await app.practice.schedulers().get(retention);
      const { schedule } = scheduler.review(card.fsrs, card.id, rating, at);
      const title = titleOf(turn);
      const review = {
        reviewId: newReviewId(app.store),
        card,
        rating,
        exercise,
        elapsedMs,
        sessionId: session.id,
        device: session.device,
      };
      const graded: Graded = { cardId: card.id, title, rating };
      setGrades((list) => [...list, graded]);
      void app.save({ kind: 'grade', title, review, retention, schedule }, at).then((saved) => {
        if (!saved) takeBack(graded, card);
      });
      // A forgotten card comes back after at least three others. Any other card in its learning
      // steps comes back by itself, when the next step is due (learning-model.md §7).
      const forgot = rating === Rating.Forgot;
      const back = again(turn, schedule);
      session.deck.graded(back.card, forgot);
      if (session.stopped) return;
      setDone((count) => count + 1);
      const rest = session.queue.slice(1);
      moveOn(forgot ? requeue(rest, back) : rest);
    } catch (error) {
      // No schedule could be worked out, so nothing was saved and the card stays.
      report(error);
      showToast({ message: SAVE_FAILED });
    } finally {
      session.grading = false;
    }
  };

  /**
   * A grade was refused, as when another device graded the card first. It does not count here,
   * and the card does not come back in this session.
   */
  const takeBack = (graded: Graded, card: Card) => {
    setGrades((list) => list.filter((each) => each !== graded));
    session.deck.skip(card);
    const [current, ...later] = session.queue;
    const kept = later.filter((turn) => turn.card.id !== card.id);
    if (current && kept.length < later.length) show([current, ...kept]);
  };

  // Escape stops at once, also while typing an answer (screens.md §1); not in a layer above.
  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    if (event.target instanceof Element && event.target.closest(LAYERS)) return;
    event.preventDefault();
    finish();
  };
  createEffect(
    () => phase() === 'running',
    (running) => {
      if (!running) return;
      document.addEventListener('keydown', onEscape);
      return () => document.removeEventListener('keydown', onEscape);
    },
  );

  /** No card is on the screen, but one is on its way. */
  const waiting = () => phase() === 'loading' || (phase() === 'running' && queue().length === 0);
  // Offline, the lists wait for the server, so the start would wait without end. Say so at
  // once; the start goes on by itself when the connection returns.
  const view = (): Phase => (waiting() && !app.online() ? 'failed' : phase());
  // Back online, a start that waited or failed starts again, with a few more tries while
  // Firestore reconnects.
  createEffect(
    () => ({ online: app.online(), waiting: waiting() || phase() === 'failed' }),
    (now, before) => {
      if (now.online && now.waiting && before?.online === false) {
        queueMicrotask(() => void start(RECONNECT_DELAYS));
      }
    },
  );

  const failure = () => (grades().length > 0 ? NOT_CONTINUED : NOT_STARTED);
  // Said once, outside the busy region; focus stays where it was.
  const status = () => {
    if (!announcing()) return '';
    if (view() === 'loading') return 'Loading';
    if (view() === 'running') return queue().length === 0 ? 'Loading' : '';
    if (view() === 'failed') return failure();
    if (view() === 'empty') return NO_CARDS;
    return '';
  };

  return (
    <div class={styles.page}>
      <h1 class="visually-hidden">Practice</h1>
      <p class="visually-hidden" role="status">
        {status()}
      </p>
      <Switch>
        <Match when={view() === 'loading'}>
          <SessionSkeleton />
        </Match>
        <Match when={view() === 'failed'}>
          <TopBar>
            <Show when={grades().length > 0} fallback={<BackToToday />}>
              <Stop onClick={finish} />
            </Show>
          </TopBar>
          <EmptyState
            icon="alert"
            title={failure()}
            action={
              <Button variant="secondary" icon="refresh" onClick={() => void start()}>
                Try again
              </Button>
            }
          >
            Check your connection and try again.
          </EmptyState>
        </Match>
        <Match when={view() === 'empty'}>
          <EmptyState
            icon="library"
            title={NO_CARDS}
            action={
              <ButtonLink href="/" variant="secondary" icon="arrow-left">
                Back to Today
              </ButtonLink>
            }
          >
            Cards you approve in the Inbox appear here.
          </EmptyState>
        </Match>
        <Match when={view() === 'running'}>
          <TopBar>
            <Stop onClick={finish} />
            <div class={styles.route}>
              {/* Past the due cards the line has no end: one more stop is always ahead. */}
              <RouteLine
                total={done() + (dueAhead() || 2)}
                done={done()}
                current
                label={positionLabel(done(), dueAhead())}
              />
            </div>
            <span class={styles.count} aria-hidden="true">
              {positionText(done(), dueAhead())}
            </span>
          </TopBar>
          {/* Keyed: each turn is a new card, with its own answer and state. The queue is empty
              only while the next cards are read. */}
          <Show when={queue()[0]} keyed fallback={<CardSkeleton />}>
            {(turn: Turn) => (
              <Step turn={turn} onGrade={(...answer) => void grade(turn, ...answer)} />
            )}
          </Show>
        </Match>
        <Match when={view() === 'summary'}>
          <Summary outcome={outcomeOf(grades())} elapsedMs={elapsed()} />
        </Match>
      </Switch>
    </div>
  );
}

/** The bar above the card: the way out and the route line. */
function TopBar(props: { children: JSX.Element }) {
  return <div class={styles.top}>{props.children}</div>;
}

function Stop(props: { onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="small"
      icon="x"
      aria-keyshortcuts="Escape"
      class={styles.exit}
      onClick={() => props.onClick()}
    >
      Stop
    </Button>
  );
}

function BackToToday() {
  return (
    <ButtonLink href="/" variant="ghost" size="small" icon="arrow-left" class={styles.exit}>
      Today
    </ButtonLink>
  );
}

/** The session while it starts. The page's live region says so. */
function SessionSkeleton() {
  return (
    <>
      <TopBar>
        <BackToToday />
        <div class={styles.route}>
          <Skeleton height="var(--space-0-5)" />
        </div>
      </TopBar>
      <CardSkeleton />
    </>
  );
}

/** The next card while it is read, in a card's shape. */
function CardSkeleton() {
  return (
    <div class={styles.loading} aria-busy="true">
      <Surface class={styles.skeletonCard}>
        <Skeleton width="40%" height="var(--text-small)" />
        <Skeleton width="60%" height="var(--text-headline)" />
        <Skeleton width="90%" />
        <Skeleton width="70%" />
      </Surface>
      <Skeleton height="var(--size-button)" class={styles.skeletonAction} />
    </div>
  );
}
