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
 * How long the learner waits for the server's next card before the cards this device keeps take
 * its place. A lost connection can take much longer to notice.
 */
const PATIENCE_MS = 3000;
/** How long the lists this device keeps may take to load. It may keep none. */
const LOAD_MS = 2000;

/** Layers above the screen; Escape there closes them. */
const LAYERS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

const NOT_STARTED = 'Could not start the session.';
/** The queue ran out, and the next cards could not be read. */
const NOT_CONTINUED = 'Could not load the next card.';
const NO_CARDS = 'No cards to practise.';
/** Without a connection, at the start and later. */
const NONE_KEPT = 'No cards on this device.';
const NO_MORE_KEPT = 'No more cards on this device.';

type Phase = 'loading' | 'failed' | 'empty' | 'running' | 'summary';

const pause = (ms: number) => new Promise<undefined>((done) => setTimeout(done, ms));

/**
 * Practice (screens.md §7): shows one card after another until the learner stops, or until
 * every card was shown, then the summary. The address carries the topic (`?topic=`). Which
 * card comes next is the deck's part (deck.ts); this screen keeps the queue filled, stores the
 * grades and shows where the session is. Without a connection it goes on with the cards this
 * device keeps, and takes the server's again when the connection is back (ADR 0020).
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
          synced: app.whenSynced(),
          due: app.practice.due(),
          fresh: fresh(),
          newCards: app.settings().session.newCards,
          schedulers: app.practice.schedulers(),
        })),
      // The app-wide new cards: a topic's own come from the server.
      known: () =>
        Promise.race([
          resolve(() => ({
            due: app.practice.due(),
            fresh: app.practice.fresh(),
            newCards: app.settings().session.newCards,
            schedulers: app.practice.schedulers(),
          })),
          pause(LOAD_MS),
        ]),
      items: app.practice.items,
    }),
    /** The card on the screen, then those that come next. */
    queue: [] as readonly Turn[],
    /** Cards this device kept, until the server says what became of them. */
    unchecked: new Set<Turn>(),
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
  const online = () => untrack(app.online);

  /** The queue as it is now. */
  const show = (turns: readonly Turn[]) => {
    session.queue = turns;
    setQueue(turns);
    setDueAhead(session.deck.dueAhead(turns.map((turn) => turn.card)));
  };

  /** Adds cards behind those in the queue; the first ones start the session. */
  const add = (turns: readonly Turn[]) => {
    const joined = session.deck.take(turns);
    if (joined.length === 0) return;
    show([...session.queue, ...joined]);
    session.startedAt ??= app.now().getTime();
    setPhase('running');
  };
  const addUnchecked = (turns: readonly Turn[]) => {
    for (const turn of turns) session.unchecked.add(turn);
    add(turns);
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
        const previous = session.queue.at(-1)?.card;
        if (online()) {
          const turns = await session.deck.next(BATCH, previous, signal);
          if (turns.length === 0) break;
          add(turns);
        } else {
          const turns = await session.deck.kept(BATCH, previous);
          signal.throwIfAborted();
          if (turns.length === 0) break;
          addUnchecked(turns);
        }
      }
      if (session.queue.length > 0) return;
      if (!online()) setPhase('failed');
      else if (session.startedAt === undefined) setPhase('empty');
      else finish();
    } finally {
      if (refilling === signal) refilling = undefined;
    }
  };

  /** Shows cards this device keeps, when the server's are too late or cannot be read. */
  const goOnAlone = async (signal: AbortSignal) => {
    const turns = await session.deck.kept(BATCH, undefined);
    if (signal.aborted || session.queue.length > 0) return;
    addUnchecked(turns);
    void check(signal);
  };

  /** A refill failed. With cards left in the queue, the next card tries again. */
  const failed = async (error: unknown, signal: AbortSignal) => {
    if (signal.aborted) return;
    report(error);
    if (session.queue.length === 0 && isUnavailable(error)) await goOnAlone(signal);
    if (!signal.aborted && session.queue.length === 0) setPhase('failed');
  };

  /** Shows the next card, and prepares more while the learner practises. */
  const moveOn = (next: readonly Turn[]) => {
    show(next);
    const { signal } = run;
    if (refilling === signal) return;
    refill(signal).catch((error: unknown) => failed(error, signal));
  };

  /** Once the server answers, the cards in the queue that this device kept are as it has them. */
  const check = async (signal: AbortSignal) => {
    const turns = session.queue.filter((turn) => session.unchecked.has(turn));
    if (turns.length === 0) return;
    try {
      const checked = await session.deck.check(turns);
      if (signal.aborted) return;
      const queue = session.queue.flatMap((turn, index) => {
        const now = checked.get(turn);
        if (now === undefined) return turn;
        session.unchecked.delete(turn);
        // Graded meanwhile: whether the grade counts is for the server to say.
        if (index === 0 && session.grading) return turn;
        if (now === null) session.deck.skip(turn.card);
        return now ?? [];
      });
      if (queue.length === session.queue.length) {
        if (queue.some((turn, index) => turn !== session.queue[index])) show(queue);
        return;
      }
      if (queue.length === 0 && untrack(done) === 0) {
        // Nothing was practised yet, so the session still has to start.
        session.startedAt = undefined;
        setPhase('loading');
      }
      moveOn(queue);
    } catch (error) {
      if (!signal.aborted) report(error);
    }
  };

  /**
   * Starts the session, or goes on with it, from the server or without a connection: shows the
   * loading state while there is no card, then the first one. With a connection it opens with a
   * card this device keeps, and the other cards come behind it.
   */
  const start = async () => {
    // A start queued just before the learner left: its lists would never settle.
    if (gone || session.stopped) return;
    run.abort();
    run = new AbortController();
    const { signal } = run;
    if (session.queue.length === 0) setPhase('loading');
    try {
      if (online()) {
        const first = session.startedAt === undefined ? await session.deck.first() : undefined;
        signal.throwIfAborted();
        if (first) addUnchecked([first]);
        void check(signal);
      }
      await refill(signal);
    } catch (error) {
      await failed(error, signal);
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

  /** No card is on the screen, but one is on its way. */
  const waiting = () => phase() === 'loading' || (phase() === 'running' && queue().length === 0);
  // The way out is Stop, which shows the summary, while a card is on screen or one was graded.
  // Before that it leads back to Today.
  const canStop = () =>
    phase() === 'running' || (grades().length > 0 && (waiting() || phase() === 'failed'));

  // Escape stops at once, also while typing an answer (screens.md §1); not in a layer above.
  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    if (event.target instanceof Element && event.target.closest(LAYERS)) return;
    event.preventDefault();
    finish();
  };
  createEffect(canStop, (listening) => {
    if (!listening) return;
    document.addEventListener('keydown', onEscape);
    return () => document.removeEventListener('keydown', onEscape);
  });

  // The next cards come from the server, or from this device while there is no connection.
  createEffect(app.online, (_, before) => {
    if (before === undefined || untrack(phase) === 'empty') return;
    queueMicrotask(() => void start());
  });
  createEffect(
    () => waiting() && app.online(),
    (patient) => {
      if (!patient) return;
      const timer = setTimeout(() => void goOnAlone(run.signal), PATIENCE_MS);
      return () => clearTimeout(timer);
    },
  );

  const failure = () => {
    const started = grades().length > 0;
    if (!app.online()) return started ? NO_MORE_KEPT : NONE_KEPT;
    return started ? NOT_CONTINUED : NOT_STARTED;
  };
  // Said once, outside the busy region; focus stays where it was.
  const status = () => {
    if (!announcing()) return '';
    if (waiting()) return 'Loading';
    if (phase() === 'failed') return failure();
    return phase() === 'empty' ? NO_CARDS : '';
  };

  return (
    <div class={styles.page}>
      <h1 class="visually-hidden">Practice</h1>
      <p class="visually-hidden" role="status">
        {status()}
      </p>
      <Switch>
        <Match when={phase() === 'loading'}>
          <TopBar>
            <WayOut canStop={canStop()} onStop={finish} />
            <div class={styles.route}>
              <Skeleton height="var(--space-0-5)" />
            </div>
          </TopBar>
          <CardSkeleton />
        </Match>
        <Match when={phase() === 'failed'}>
          <TopBar>
            <WayOut canStop={canStop()} onStop={finish} />
          </TopBar>
          <Show
            when={app.online()}
            fallback={
              <EmptyState icon="wifi-off" title={failure()}>
                Practice goes on when you are back online.
              </EmptyState>
            }
          >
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
          </Show>
        </Match>
        <Match when={phase() === 'empty'}>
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
        <Match when={phase() === 'running'}>
          <TopBar>
            <WayOut canStop={canStop()} onStop={finish} />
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
        <Match when={phase() === 'summary'}>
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

/** Stop, or the link to Today while there is nothing to stop. */
function WayOut(props: { canStop: boolean; onStop: () => void }) {
  return (
    <Show
      when={props.canStop}
      fallback={
        <ButtonLink href="/" variant="ghost" size="small" icon="arrow-left" class={styles.exit}>
          Today
        </ButtonLink>
      }
    >
      <Button
        variant="ghost"
        size="small"
        icon="x"
        shortcut="Esc"
        aria-keyshortcuts="Escape"
        class={styles.exit}
        onClick={() => props.onStop()}
      >
        Stop
      </Button>
    </Show>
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
