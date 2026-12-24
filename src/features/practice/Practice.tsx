import { useLocation } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  Match,
  onCleanup,
  onSettled,
  resolve,
  Show,
  Switch,
} from 'solid-js';
import { cardsAhead, NEW_CARDS_LIMIT, newCardsAfter } from '~/data/cards';
import { isUnavailable } from '~/data/errors';
import { readItems } from '~/data/items';
import {
  CardUnavailableError,
  newReviewId,
  ReviewedElsewhereError,
  recordReview,
} from '~/data/reviews';
import type { Card } from '~/data/schemas';
import { retentionFor } from '~/domain/cards';
import { type Exercise, Rating } from '~/domain/model';
import type { Schedulers } from '~/domain/scheduler';
import { requeue } from '~/domain/session';
import { SAVE_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { type DeviceKind, deviceKind } from '~/platform';
import { Button, ButtonLink, EmptyState, RouteLine, Skeleton, Surface, showToast } from '~/ui';
import { createFreshCards } from './fresh';
import styles from './Practice.module.css';
import { buildPlan, type PlanInput } from './plan';
import { Step } from './Step';
import { Summary } from './Summary';
import { again, type Graded, outcomeOf, type Turn, titleOf, turnFor } from './session';

/**
 * Any duration. Whether a plan is empty does not depend on how long cards take: a plan always
 * takes its first card (learning-model.md §7, step 4).
 */
const ANY_LENGTH = () => 1;

/** Pages of new cards read after the first one, at most: 200 cards, as for Practise ahead. */
const MORE_PAGES = 4;

/**
 * Waits, in milliseconds, before each new try of a start when the connection returns. The
 * browser says it is online a moment before Firestore has reconnected, and until then a read
 * from the server fails at once.
 */
const RECONNECT_DELAYS = [1000, 2000, 4000, 8000];

/** Layers above the screen; Escape there closes them. */
const LAYERS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

const NOT_STARTED = 'Could not start the session.';
const NOTHING_LEFT = 'Nothing to practise now.';
/** The card's stored schedule moved on after the session read it (learning-model.md §6). */
const REVIEWED_ELSEWHERE = 'This card was practised on another device, so it is skipped here.';
/** The stored card is gone or damaged. */
const CARD_UNAVAILABLE = 'This card could not be read, so it is skipped.';

type Phase = 'loading' | 'failed' | 'empty' | 'running' | 'summary';

/** One session: from the start (or Practise more) to its summary. */
interface Session {
  id: string;
  startedAt: number;
  /** The session length the learner chose, in milliseconds. */
  lengthMs: number;
  schedulers: Schedulers;
  device: DeviceKind;
  /** Grades stored so far. */
  graded: number;
  /** A grade is being saved; another waits until it is done. */
  saving: boolean;
  /** The session has ended: after Stop, the last card, or when the time is up. */
  stopped: boolean;
}

/**
 * Practice (screens.md §7): runs the session Today showed, one card at a time, then the
 * summary. The address carries the filter (`?topic=`, `?ahead=1`). The session is built from
 * the shared listeners with Today's rules and time, so it is the one Today sized.
 */
export function Practice() {
  const app = useApp();
  const location = useLocation();
  const filter = createMemo(() => {
    const query = new URLSearchParams(location.search);
    return { topicId: query.get('topic') || undefined, ahead: query.get('ahead') === '1' };
  });
  // Practise ahead takes no new cards, so it follows no topic's new cards either.
  const fresh = createFreshCards(app, () => (filter().ahead ? undefined : filter().topicId));

  const [phase, setPhase] = createSignal<Phase>('loading');
  const [queue, setQueue] = createSignal<Turn[]>([]);
  // Cards graded in this session, for the route line.
  const [done, setDone] = createSignal(0);
  const [grades, setGrades] = createSignal<Graded[]>([]);
  const [saving, setSaving] = createSignal<Rating | null>(null);
  const [elapsed, setElapsed] = createSignal(0);
  // Cards graded in this sitting, as they were before. Practise more leaves them and their
  // siblings out (learning-model.md §7): the plan finds the siblings through these cards.
  const [practised, setPractised] = createSignal<ReadonlyMap<string, Card>>(new Map());
  // Cards whose grade is being saved. Practise more leaves them out too: their grade may land
  // after the next session has started.
  const [inFlight, setInFlight] = createSignal<ReadonlyMap<string, Card>>(new Map());
  // The live region starts empty, so that what it says later is announced.
  const [announcing, setAnnouncing] = createSignal(false);

  // Read by the handlers; a signal shows a new value only after the next flush.
  let session: Session | undefined;
  // One review id per showing of a card, so saving a grade again never logs it twice.
  const reviewIds = new WeakMap<Turn, string>();
  // Cards not due yet, read once for Practise ahead; Practise more takes the rest of them.
  let ahead: Card[] | undefined;
  // Each start counts: a start that a newer one replaced stops. So does one that outlived the
  // screen, with the try it was waiting for.
  let starts = 0;
  let gone = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => {
    gone = true;
    clearTimeout(retry);
  });
  const current = (start: number) => start === starts && !gone;
  // A read or write that fails because Firestore cannot reach its server is expected, and the
  // screen already says so. Every other failure is reported, for whoever reads the console,
  // also one that happens offline.
  const report = (error: unknown) => {
    if (!isUnavailable(error)) console.error('Orbit:', error);
  };
  // A newer start and leaving the screen clear the wait, so a start that wakes is current.
  const pause = (ms: number) =>
    new Promise<void>((done) => {
      retry = setTimeout(done, ms);
    });

  /** The cards a plan chooses from, and what it leaves out. */
  const candidates = (cards: readonly Card[]) => {
    const before = [...practised().values(), ...inFlight().values()];
    return { cards: [...cards, ...before], exclude: new Set(before.map((card) => card.id)) };
  };

  /**
   * Builds the session and reads its cards' items, then shows the first card. Throws when a
   * read fails; returns without a change once start `mine` is no longer the current one.
   */
  const prepare = async (mine: number) => {
    const { topicId, ahead: early } = filter();
    const inputs = await resolve(() => ({
      // The cards to practise now, not this device's copy of an earlier list.
      synced: app.synced(),
      settings: app.settings(),
      estimate: app.practice.estimate(),
      schedulers: app.practice.schedulers(),
      due: early ? [] : app.practice.due(),
      fresh: early ? [] : fresh(),
    }));
    if (!current(mine)) return;
    // Today's time, which moves each minute, not the device clock: the plan is Today's.
    const now = app.clock();
    if (early && ahead === undefined) {
      // From the server: offline, the cache may hold only some of them.
      const read = await cardsAhead(app.store, now, { topicId, fromServer: true });
      if (!current(mine)) return;
      ahead = read;
    }
    const { session: length } = inputs.settings;
    const mode = early ? 'ahead' : 'due';
    const input: PlanInput = {
      ...candidates(early ? (ahead ?? []) : [...inputs.due, ...inputs.fresh]),
      topicId,
      now,
      session: length,
      estimate: inputs.estimate,
      schedulers: inputs.schedulers,
    };
    let plan = buildPlan(input, mode);
    // The plan used up a full page of new cards before the time or the new-card limit ran
    // out: large sibling groups fill a page with few usable cards, so read on (architecture.md
    // §3, reads). Today does not, so then the session has more new cards than Today showed.
    let page: readonly Card[] = inputs.fresh;
    for (let pages = 0; pages < MORE_PAGES; pages += 1) {
      const last = page.at(-1);
      if (last === undefined || page.length < NEW_CARDS_LIMIT || plan.end !== 'cards') break;
      page = await newCardsAfter(app.store, last, { topicId, limit: NEW_CARDS_LIMIT });
      if (!current(mine)) return;
      input.cards = [...input.cards, ...page];
      plan = buildPlan(input, mode);
    }
    const byId = new Map(input.cards.map((card) => [card.id, card]));
    const chosen = plan.cards.flatMap((entry) => byId.get(entry.id) ?? []);
    const items = await readItems(
      app.store,
      chosen.map((card) => card.itemId),
    );
    if (!current(mine)) return;
    const byItem = new Map(items.map((item) => [item.id, item]));
    // A card whose item was archived or cannot be read is left out; it stays due.
    const turns = chosen.flatMap((card) => turnFor(card, byItem.get(card.itemId)) ?? []);
    if (turns.length === 0) {
      setPhase('empty');
      return;
    }
    session = {
      id: crypto.randomUUID(),
      startedAt: app.now().getTime(),
      lengthMs: length.minutes * 60_000,
      schedulers: inputs.schedulers,
      device: deviceKind(),
      graded: 0,
      saving: false,
      stopped: false,
    };
    setQueue(turns);
    setDone(0);
    setGrades([]);
    setSaving(null);
    setPhase('running');
  };

  /**
   * Starts a session: shows the loading state, then the first card. When a try fails, it tries
   * again after each of the `retries` delays, then says it could not start.
   */
  const start = async (retries: readonly number[] = []) => {
    // A start queued just before the learner left: its lists would never settle.
    if (gone) return;
    const mine = ++starts;
    clearTimeout(retry);
    setPhase('loading');
    for (let tries = 0; ; tries += 1) {
      try {
        await prepare(mine);
        return;
      } catch (error) {
        if (!current(mine)) return;
        const delay = retries[tries];
        if (delay === undefined) {
          report(error);
          setPhase('failed');
          return;
        }
        await pause(delay);
      }
    }
  };

  /** Try again, and Practise more: a new session from what is left. */
  const restart = () => void start();

  // After the first render, outside it: the start waits for data, which a render must not.
  onSettled(() => {
    queueMicrotask(() => {
      setAnnouncing(true);
      void start();
    });
  });

  /**
   * Duration estimates follow the reviews just stored (learning-model.md §7, step 4). They are
   * read again once per session: when it has ended, or after, when the grade that was saving
   * then is done.
   */
  const refreshEstimate = (run: Session) => {
    if (run.stopped && !run.saving && run.graded > 0) app.practice.refreshEstimate();
  };

  /** Ends the session, once, and shows the summary. Cards not graded stay due. */
  const finish = () => {
    const run = session;
    if (run === undefined || run.stopped) return;
    run.stopped = true;
    setElapsed(app.now().getTime() - run.startedAt);
    setPhase('summary');
    refreshEstimate(run);
  };

  /** Shows the next card, or the summary when none is left or the time is up (§7, step 8). */
  const moveOn = (run: Session, next: Turn[]) => {
    if (next.length === 0 || app.now().getTime() - run.startedAt >= run.lengthMs) finish();
    else setQueue(next);
  };

  const markInFlight = (card: Card, saving: boolean) =>
    setInFlight((cards) => {
      const next = new Map(cards);
      if (saving) next.set(card.id, card);
      else next.delete(card.id);
      return next;
    });

  const grade = async (rating: Rating, exercise: Exercise, elapsedMs: number) => {
    const run = session;
    const turn = queue()[0];
    if (run === undefined || run.saving || turn === undefined || !app.online()) return;
    run.saving = true;
    setSaving(rating);
    markInFlight(turn.card, true);
    const reviewId = reviewIds.get(turn) ?? newReviewId(app.store);
    reviewIds.set(turn, reviewId);
    try {
      // The learner's memory target for the item's level now, whatever target the card's last
      // review used: a changed target applies from each card's next review (learning-model.md
      // §4). The level is the one the session read with the card's item.
      const target = retentionFor(turn.level, app.settings().retention);
      const scheduler = await run.schedulers.get(target);
      const review = {
        reviewId,
        card: turn.card,
        rating,
        exercise,
        elapsedMs,
        sessionId: run.id,
        device: run.device,
      };
      // The stored grade: a grade saved before, whose answer was lost, keeps its first rating.
      const stored = await recordReview(app.store, review, scheduler, app.now());
      // The first grade of a card in this sitting keeps the card as the plan knew it.
      setPractised((cards) =>
        cards.has(turn.card.id) ? cards : new Map([...cards, [turn.card.id, turn.card]]),
      );
      run.graded += 1;
      // A later session has started: this grade is not part of it.
      if (run !== session) return;
      const graded = { cardId: turn.card.id, title: titleOf(turn), rating: stored.rating };
      setGrades((list) => [...list, graded]);
      // Stopped while the grade was saved: the summary counts it, and nothing moves on.
      if (run.stopped) return;
      const rest = queue().slice(1);
      setDone((count) => count + 1);
      // A forgotten card comes back after at least three others (learning-model.md §7).
      const forgot = stored.rating === Rating.Forgot;
      moveOn(run, forgot ? requeue(rest, again(turn, stored.schedule)) : rest);
    } catch (error) {
      const skipped = skipMessage(error);
      if (skipped !== undefined) {
        // Not graded here and not counted: the other device's review stands, or the card
        // cannot be graded at all. The data layer already reported a damaged card.
        showToast({ message: skipped });
        if (!run.stopped) moveOn(run, queue().slice(1));
      } else {
        // The card stays on screen to grade again; after Stop it stays due.
        report(error);
        showToast({ message: SAVE_FAILED });
      }
    } finally {
      run.saving = false;
      markInFlight(turn.card, false);
      if (run === session) setSaving(null);
      // The session ended with this grade, or while it was saving: its last grade is done.
      refreshEstimate(run);
    }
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

  // Offline, the lists wait for the server, so the start would wait without end. Say so at
  // once; the start goes on by itself when the connection returns.
  const view = (): Phase => (phase() === 'loading' && !app.online() ? 'failed' : phase());
  // Back online, a start that waited or failed starts again, with a few more tries while
  // Firestore reconnects.
  createEffect(
    () => ({ online: app.online(), waiting: phase() === 'loading' || phase() === 'failed' }),
    (now, before) => {
      if (now.online && now.waiting && before?.online === false) {
        queueMicrotask(() => void start(RECONNECT_DELAYS));
      }
    },
  );

  const total = () => done() + queue().length;
  // Practise more is offered only when the next session would have cards (screens.md §7).
  const more = createMemo(() => {
    if (phase() !== 'summary') return false;
    const { topicId, ahead: early } = filter();
    const plan = buildPlan(
      {
        ...candidates(early ? (ahead ?? []) : [...app.practice.due(), ...fresh()]),
        topicId,
        now: app.clock(),
        session: app.settings().session,
        estimate: ANY_LENGTH,
        schedulers: app.practice.schedulers(),
      },
      early ? 'ahead' : 'due',
    );
    return plan.cards.length > 0;
  });
  // Said once, outside the busy region; focus stays where it was.
  const status = () => {
    if (!announcing()) return '';
    if (view() === 'loading') return 'Loading';
    if (view() === 'failed') return NOT_STARTED;
    if (view() === 'empty') return NOTHING_LEFT;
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
            <BackToToday />
          </TopBar>
          <EmptyState
            title={NOT_STARTED}
            action={
              <Button variant="secondary" icon="refresh" onClick={restart}>
                Try again
              </Button>
            }
          >
            Check your connection and try again.
          </EmptyState>
        </Match>
        <Match when={view() === 'empty'}>
          <EmptyState
            title={NOTHING_LEFT}
            action={
              <ButtonLink href="/" variant="secondary" icon="arrow-left">
                Back to Today
              </ButtonLink>
            }
          >
            Cards come back here when they are due.
          </EmptyState>
        </Match>
        <Match when={view() === 'running'}>
          <TopBar>
            <Button
              variant="ghost"
              size="small"
              icon="x"
              aria-keyshortcuts="Escape"
              class={styles.exit}
              onClick={finish}
            >
              Stop
            </Button>
            <div class={styles.route}>
              <RouteLine
                total={total()}
                done={done()}
                current
                label={`Card ${done() + 1} of ${total()}`}
              />
            </div>
            <span class={styles.count} aria-hidden="true">
              {done() + 1} of {total()}
            </span>
          </TopBar>
          {/* Keyed: each turn is a new card, with its own answer and state. */}
          <Show when={queue()[0]} keyed>
            {(turn: Turn) => (
              <Step turn={turn} online={app.online()} saving={saving()} onGrade={grade} />
            )}
          </Show>
        </Match>
        <Match when={view() === 'summary'}>
          <Summary
            outcome={outcomeOf(grades())}
            elapsedMs={elapsed()}
            more={more()}
            onMore={restart}
          />
        </Match>
      </Switch>
    </div>
  );
}

/** The notice for a card that is skipped instead of graded, or undefined to grade it again. */
function skipMessage(error: unknown): string | undefined {
  if (error instanceof ReviewedElsewhereError) return REVIEWED_ELSEWHERE;
  if (error instanceof CardUnavailableError) return CARD_UNAVAILABLE;
  return undefined;
}

/** The bar above the card: the way out and the route line. */
function TopBar(props: { children: JSX.Element }) {
  return <div class={styles.top}>{props.children}</div>;
}

function BackToToday() {
  return (
    <ButtonLink href="/" variant="ghost" size="small" icon="arrow-left" class={styles.exit}>
      Today
    </ButtonLink>
  );
}

/** The session while it is built, in the card's shape. The page's live region says so. */
function SessionSkeleton() {
  return (
    <div class={styles.loading} aria-busy="true">
      <TopBar>
        <BackToToday />
        <div class={styles.route}>
          <Skeleton height="var(--space-0-5)" />
        </div>
      </TopBar>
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
