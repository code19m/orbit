import { createEffect, createMemo, createSignal, onCleanup, untrack } from 'solid-js';
import { AiError } from '~/ai/client';
import type { Proposal } from '~/domain/content';
import { type CardContent, changedParts } from '~/domain/edit';
import { aiMessage } from '~/features/common';
import { useApp } from '~/features/context';
import { contentOf } from './draft-view';

/** Messages from screens.md §11. */
export const CARD_CHANGED = 'The card was changed. The changed parts are highlighted.';
export const NO_CHANGE = 'The AI did not change anything.';
export const ADDED_TO_NOTES = 'Added to notes.';
/** What the learner asked for: an answer about the card, or a change to it. */
export type AskMode = 'ask' | 'change';

/** How a request that reached the AI ended. */
type Outcome =
  | { state: 'answered'; answer: string; added: boolean }
  | { state: 'changed' }
  | { state: 'unchanged' };

/** One request in the thread, and how it ended. A stopped one keeps the learner's words. */
export type Turn = { id: number; mode: AskMode; text: string } & (
  | { state: 'pending' }
  | Outcome
  | { state: 'failed'; message: string }
  | { state: 'stopped' }
);

/** The request running now, and the draft it was sent for. */
interface Request {
  id: number;
  mode: AskMode;
  text: string;
  draft: unknown;
}

/** Something for screen readers to hear. Each is new, so the same words twice are read twice. */
export interface News {
  id: number;
  text: string;
}

export interface ConversationOptions {
  /** The card as the learner sees it, with their edits. */
  card: () => CardContent | undefined;
  /** The card tidied for approval; undefined while it needs a change. */
  checkedCard: () => CardContent | undefined;
  /**
   * The AI's draft, whose level and topics a change starts from; none for a card the learner
   * wrote themselves.
   */
  proposal: () => Proposal | undefined;
  /** Takes the card the AI changed, with the parts that changed. */
  onChange: (card: CardContent, changed: ReadonlySet<string>) => void;
  /** Adds an answer to the card's notes. */
  onAddToNotes: (answer: string) => void;
  /**
   * The draft on screen, such as its revision. A change belongs to the draft it was sent for:
   * once another one shows, the change stops, as if the learner pressed Stop.
   */
  draft: () => unknown;
}

export interface Conversation {
  turns: () => readonly Turn[];
  /** The composer's text. */
  text: () => string;
  setText: (text: string) => void;
  /** The request running now, if any: one at a time. */
  running: () => AskMode | null;
  /**
   * True from the moment a change is sent until it ends. For handlers: `running` shows a new
   * request only after the screen's next update.
   */
  changing: () => boolean;
  send: (mode: AskMode) => void;
  retry: (id: number) => void;
  /**
   * Stops the running request. Its words go back to the composer when that is empty; else the
   * turn stays in the thread, marked as stopped.
   */
  stop: () => void;
  /** What the last request brought, for screen readers. */
  news: () => News | undefined;
  addToNotes: (id: number) => void;
}

/** What screen readers hear when a request ends: the answer itself, or what happened. */
function newsOf(outcome: Outcome | { state: 'failed'; message: string }): string {
  switch (outcome.state) {
    case 'answered':
      return outcome.answer;
    case 'changed':
      return CARD_CHANGED;
    case 'unchanged':
      return NO_CHANGE;
    case 'failed':
      return outcome.message;
  }
}

/**
 * The card as a draft, as `refine` takes it: with the AI's level and topics, or, for a card the
 * learner wrote, with none suggested. A change keeps only the content (screens.md §6).
 */
function proposalWith(base: Proposal | undefined, card: CardContent): Proposal {
  const level = base?.level ?? 'recognize';
  const topics = base?.topics ?? [];
  switch (card.kind) {
    case 'vocab':
      return { kind: 'vocab', content: card.content, level, topics };
    case 'grammar':
      return { kind: 'grammar', content: card.content, level, topics };
    case 'question': {
      const split = base?.kind === 'question' ? base.split : undefined;
      return { kind: 'question', content: card.content, level, topics, split };
    }
  }
}

/**
 * Ask the AI (screens.md §6, item step 3): questions about the card, answered in a thread, and
 * requests to change it, which replace the card on screen. Nothing is saved here: a changed
 * card is an edit like the learner's own, saved with Approve.
 */
export function createConversation(options: ConversationOptions): Conversation {
  const app = useApp();
  const [storedTurns, setTurns] = createSignal<readonly Turn[]>([]);
  const [typed, setTyped] = createSignal('');
  const [request, setRequest] = createSignal<Request | null>(null);
  // A change sent for an earlier draft: stopped, as if with Stop, from the update that shows the
  // new draft. The thread, the composer and `running` read it so, until a handler writes it down
  // (`settle`). An effect that stopped it would leave them one update behind the new draft.
  const outdated = (): Request | undefined => {
    const now = request();
    return now?.mode === 'change' && now.draft !== options.draft() ? now : undefined;
  };
  // Where Stop puts the words: back in the composer when that is empty, else in the thread.
  const backInComposer = () => typed().trim() === '';
  const text = () => {
    const stopped = outdated();
    return stopped && backInComposer() ? stopped.text : typed();
  };
  const turns = createMemo((): readonly Turn[] => {
    const stopped = outdated();
    const list = storedTurns();
    if (stopped === undefined) return list;
    if (backInComposer()) return list.filter((each) => each.id !== stopped.id);
    const { id, mode, text: words } = stopped;
    return list.map((each) =>
      each.id === id ? { id, mode, text: words, state: 'stopped' } : each,
    );
  });
  const running = () => (outdated() ? null : (request()?.mode ?? null));
  const [news, setNews] = createSignal<News | undefined>(undefined);
  let nextNews = 0;
  const tell = (text: string) => setNews({ id: nextNews++, text });
  // Read by the handlers: the signal shows a new value only after the next flush.
  let current: (Request & { controller: AbortController }) | undefined;
  let nextId = 0;

  const update = (id: number, turn: Turn) =>
    setTurns((list) => list.map((each) => (each.id === id ? turn : each)));

  /** Ends a request with Stop's result: its words go back to the composer, or stay in the thread. */
  const giveBack = ({ id, mode, text: words }: Omit<Request, 'draft'>) => {
    setRequest(null);
    if (untrack(backInComposer)) {
      setTurns((list) => list.filter((each) => each.id !== id));
      setTyped(words);
    } else {
      update(id, { id, mode, text: words, state: 'stopped' });
    }
  };

  /**
   * Writes down a change that a new draft stopped, as it shows. Each handler does this before it
   * writes anything, and reads what it needs before, as the screen shows it.
   */
  const settle = () => {
    const stopped = untrack(outdated);
    if (stopped) giveBack(stopped);
  };

  // A new draft ends the request of a change sent for the old one: the change would replace the
  // new card. What shows is worked out above, so nothing is written here.
  createEffect(options.draft, (draft) => {
    if (current?.mode !== 'change' || current.draft === draft) return;
    current.controller.abort();
    current = undefined;
  });

  /** Asks the AI. A change is applied to the card here, unless the request was stopped. */
  const call = async (mode: AskMode, words: string, signal: AbortSignal): Promise<Outcome> => {
    const card = mode === 'change' ? options.checkedCard() : options.card();
    const draft = options.proposal();
    if (card === undefined) throw new AiError('failed');
    if (mode === 'ask') {
      const question = { kind: card.kind, content: card.content, question: words };
      const answer = await app.ai.ask(question, { signal });
      return { state: 'answered', answer, added: false };
    }
    const settings = app.settings();
    const result = await app.ai.refine(
      {
        languages: settings.translationLanguages,
        aboutMe: settings.aboutMe,
        proposal: proposalWith(draft, card),
        request: words,
        topics: app.topics().map((topic) => topic.name),
      },
      { signal },
    );
    signal.throwIfAborted();
    // A change keeps the kind; a card of another kind is not this card changed.
    if (result.kind !== card.kind) throw new AiError('invalid-output');
    const after = contentOf(result);
    const changed = changedParts(card, after);
    if (changed.size === 0) return { state: 'unchanged' };
    options.onChange(after, changed);
    return { state: 'changed' };
  };

  const run = async (id: number, mode: AskMode, words: string) => {
    const controller = new AbortController();
    const draft = untrack(options.draft);
    current = { id, mode, text: words, draft, controller };
    setRequest({ id, mode, text: words, draft });
    let outcome: Outcome | { state: 'failed'; message: string };
    try {
      outcome = await call(mode, words, controller.signal);
    } catch (error) {
      outcome = { state: 'failed', message: aiMessage(error) };
    }
    // Stopped, or the screen closed: the request no longer counts.
    if (controller.signal.aborted) return;
    current = undefined;
    setRequest(null);
    update(id, { id, mode, text: words, ...outcome });
    tell(newsOf(outcome));
  };

  const send = (mode: AskMode) => {
    // The words the composer shows. Read before `settle`: what it writes shows only after the
    // next flush, so `typed` would still be empty when a new draft gave the words back.
    const words = untrack(text).trim();
    settle();
    if (words === '' || current !== undefined || !app.online()) return;
    if (mode === 'change' && options.checkedCard() === undefined) return;
    const id = nextId++;
    setTurns((list) => [...list, { id, mode, text: words, state: 'pending' }]);
    setTyped('');
    void run(id, mode, words);
  };

  const retry = (id: number) => {
    const turn = untrack(turns).find((each) => each.id === id);
    settle();
    if (turn?.state !== 'failed' || current !== undefined || !app.online()) return;
    if (turn.mode === 'change' && options.checkedCard() === undefined) return;
    update(id, { id, mode: turn.mode, text: turn.text, state: 'pending' });
    void run(id, turn.mode, turn.text);
  };

  // The words are never lost: they wait in the composer, or, when the learner has written new
  // ones there, in the thread.
  const stop = () => {
    settle();
    if (current === undefined) return;
    current.controller.abort();
    giveBack(current);
    current = undefined;
  };

  const changing = () => current?.mode === 'change';

  const setText = (value: string) => {
    settle();
    setTyped(value);
  };

  const addToNotes = (id: number) => {
    const turn = untrack(turns).find((each) => each.id === id);
    settle();
    // A running change replaces the card as it was when it started: a note added now would go.
    if (turn?.state !== 'answered' || turn.added || changing()) return;
    options.onAddToNotes(turn.answer);
    update(id, { ...turn, added: true });
    tell(ADDED_TO_NOTES);
  };

  onCleanup(() => current?.controller.abort());

  return {
    turns,
    text,
    setText,
    running,
    changing,
    send,
    retry,
    stop,
    addToNotes,
    news,
  };
}
