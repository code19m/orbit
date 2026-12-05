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
import { cardsAhead, NEW_CARDS_LIMIT, newCardsAfter, newCardsStream } from '~/data/cards';
import { readItems } from '~/data/items';
import { live, type Source } from '~/data/live';
import { recordReview } from '~/data/reviews';
import type { Card } from '~/data/schemas';
import { type Exercise, Rating } from '~/domain/model';
import type { Schedulers } from '~/domain/scheduler';
import { requeue } from '~/domain/session';
import { SAVE_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { type DeviceKind, deviceKind } from '~/platform';
import { Button, ButtonLink, EmptyState, RouteLine, Skeleton, Surface, showToast } from '~/ui';
import styles from './Practice.module.css';
import { buildPlan, type PlanInput } from './plan';
import { Step } from './Step';
import { Summary } from './Summary';
import { again, type Graded, outcomeOf, type Turn, titleOf, turnFor } from './session';

/** No topic chosen: the app-wide list of new cards is used instead. */
const NO_CARDS: Source<Card[]> = (next) => {
  next([]);
  return () => {};
};

/**
 * Any duration. Whether a plan is empty does not depend on how long cards take: a plan always
 * takes its first card (learning-model.md §7, step 4).
 */
const ANY_LENGTH = () => 1;

/** Pages of new cards read after the first one, at most: 200 cards, as for Practise ahead. */
const MORE_PAGES = 4;

/** Layers above the screen; Escape there closes them. */
const LAYERS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

const NOT_STARTED = 'Could not start the session.';
const NOTHING_LEFT = 'Nothing to practise now.';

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
}

/**
 * Practice (screens.md §7): runs the session Today showed, one card at a time, then the
 * summary. The address carries the filter (`?topic=`, `?ahead=1`). The session is built from
 * the shared listeners with Today's rules, so it is the one Today sized.
 */
export function Practice() {
  const app = useApp();
  const location = useLocation();
  const filter = createMemo(() => {
    const query = new URLSearchParams(location.search);
    return { topicId: query.get('topic') || undefined, ahead: query.get('ahead') === '1' };
  });
  // A topic's new cards come from their own query: the app-wide list holds only the oldest.
  const topicFresh = live(() => {
    const { topicId, ahead } = filter();
    return topicId === undefined || ahead ? NO_CARDS : newCardsStream(app.store, topicId);
  });
  const fresh = () => (filter().topicId === undefined ? app.practice.fresh() : topicFresh());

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

  // Read by the handlers; a signal shows a new value only after the next flush.
  let session: Session | undefined;
  // Cards not due yet, read once for Practise ahead; Practise more takes the rest of them.
  let ahead: Card[] | undefined;
  // Each start counts: a start that a newer one replaced stops. So does one that outlived the
  // screen.
  let starts = 0;
  let gone = false;
  onCleanup(() => {
    gone = true;
  });
  const current = (start: number) => start === starts && !gone;

  /** The cards a plan chooses from, and what it leaves out. */
  const candidates = (cards: readonly Card[]) => {
    const before = practised();
    return { cards: [...cards, ...before.values()], exclude: new Set(before.keys()) };
  };

  /** Builds the session and reads its cards' items, then shows the first card. */
  const prepare = async () => {
    const mine = ++starts;
    try {
      const { topicId, ahead: early } = filter();
      const inputs = await resolve(() => ({
        settings: app.settings(),
        estimate: app.practice.estimate(),
        schedulers: app.practice.schedulers(),
        due: early ? [] : app.practice.due(),
        fresh: early ? [] : fresh(),
      }));
      if (!current(mine)) return;
      const now = app.now();
      if (early && ahead === undefined) {
        ahead = await cardsAhead(app.store, now, { topicId });
        if (!current(mine)) return;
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
      // The page of new cards is full and the session has room for more of them: large sibling
      // groups can fill a page with few usable cards, so read on (architecture.md §3, reads).
      let page: readonly Card[] = inputs.fresh;
      for (let pages = 0; pages < MORE_PAGES; pages += 1) {
        const last = page.at(-1);
        const short = plan.fresh < length.newCards && plan.seconds < length.minutes * 60;
        if (last === undefined || page.length < NEW_CARDS_LIMIT || !short) break;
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
      };
      setQueue(turns);
      setDone(0);
      setGrades([]);
      setSaving(null);
      setPhase('running');
    } catch (error) {
      if (!current(mine)) return;
      console.error('Orbit:', error);
      setPhase('failed');
    }
  };

  /** Try again, and Practise more: a new session from what is left. */
  const restart = () => {
    setPhase('loading');
    void prepare();
  };

  // After the first render, outside it: the start waits for data, which a render must not.
  onSettled(() => {
    queueMicrotask(() => void prepare());
  });

  /** Ends the session and shows the summary. Cards not graded stay due. */
  const finish = () => {
    const run = session;
    if (run === undefined || phase() !== 'running') return;
    setElapsed(app.now().getTime() - run.startedAt);
    setPhase('summary');
    // Duration estimates follow the reviews just stored (learning-model.md §7, step 4).
    if (run.graded > 0) app.practice.refreshEstimate();
  };

  const grade = async (rating: Rating, exercise: Exercise, elapsedMs: number) => {
    const run = session;
    const turn = queue()[0];
    if (run === undefined || run.saving || turn === undefined || !app.online()) return;
    run.saving = true;
    setSaving(rating);
    try {
      const scheduler = await run.schedulers.get(turn.card.retention);
      const review = {
        card: turn.card,
        rating,
        exercise,
        elapsedMs,
        sessionId: run.id,
        device: run.device,
      };
      const schedule = await recordReview(app.store, review, scheduler, app.now());
      // The first grade of a card in this sitting keeps the card as the plan knew it.
      setPractised((cards) =>
        cards.has(turn.card.id) ? cards : new Map([...cards, [turn.card.id, turn.card]]),
      );
      // A later session has started: this grade is not part of it.
      if (run !== session) return;
      run.graded += 1;
      setGrades((list) => [...list, { cardId: turn.card.id, title: titleOf(turn), rating }]);
      // Stopped while the grade was saved: the summary counts it, and nothing moves on.
      if (phase() !== 'running') {
        app.practice.refreshEstimate();
        return;
      }
      const rest = queue().slice(1);
      // A forgotten card comes back after at least three others (learning-model.md §7).
      const next = rating === Rating.Forgot ? requeue(rest, again(turn, schedule)) : rest;
      setDone((count) => count + 1);
      // When time runs out, the card just graded was the last one (§7, step 8).
      if (next.length === 0 || app.now().getTime() - run.startedAt >= run.lengthMs) {
        finish();
      } else {
        setQueue(next);
      }
    } catch (error) {
      // The card stays on screen to grade again. After Stop it stays due, as unfinished
      // cards do.
      if (run === session && phase() === 'running') {
        console.error('Orbit:', error);
        showToast({ message: SAVE_FAILED });
      }
    } finally {
      run.saving = false;
      if (run === session) setSaving(null);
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
  // Said once when the session cannot start; focus stays where it was.
  const status = () => {
    if (phase() === 'failed') return NOT_STARTED;
    if (phase() === 'empty') return NOTHING_LEFT;
    return '';
  };

  return (
    <div class={styles.page}>
      <h1 class="visually-hidden">Practice</h1>
      <p class="visually-hidden" role="status">
        {status()}
      </p>
      <Switch>
        <Match when={phase() === 'loading'}>
          <SessionSkeleton />
        </Match>
        <Match when={phase() === 'failed'}>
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
        <Match when={phase() === 'empty'}>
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
        <Match when={phase() === 'running'}>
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
        <Match when={phase() === 'summary'}>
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

/** The session while it is built, in the card's shape. */
function SessionSkeleton() {
  return (
    <div class={styles.loading} aria-busy="true">
      <span class="visually-hidden" role="status">
        Loading
      </span>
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
