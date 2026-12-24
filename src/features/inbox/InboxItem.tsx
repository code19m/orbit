import { useNavigate, useParams } from '@solidjs/router';
import {
  createEffect,
  createMemo,
  createSignal,
  flush,
  Loading,
  Match,
  resolve,
  Show,
  Switch,
  untrack,
} from 'solid-js';
import {
  type Approval,
  approveItem,
  captureRelated,
  DraftChangedError,
  discardItem,
  editCapture,
  NotInInboxError,
  newItemId,
  type Related,
  redraft,
  restoreItem,
  setKind,
  splitItem,
} from '~/data/items';
import type { Item, Topic } from '~/data/schemas';
import { blankCard, type CardContent, checkContent, sameContent, withNote } from '~/domain/edit';
import { ITEM_KINDS, type ItemKind, type Level } from '~/domain/model';
import { tidyTopicName, topicKey } from '~/domain/topics';
import { CardPanel, type FamilyMember, fixCardHint, KIND_LABELS } from '~/features/card';
import { needsConnection, SAVE_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import {
  ButtonLink,
  Chip,
  Columns,
  EmptyState,
  type MenuItem,
  Skeleton,
  Surface,
  showToast,
} from '~/ui';
import { AskSection } from './Ask';
import { type CaptureFields, CaptureSection, captureFields } from './Capture';
import { createConversation } from './conversation';
import { ActionBar, DecideChoices, type TopicChoice } from './Decide';
import { CardSkeleton, CHANGED, DraftSection, SplitOffer } from './Draft';
import { contentOf, type DraftView, draftView, knownKind } from './draft-view';
import styles from './InboxItem.module.css';

/** Messages from screens.md §11. */
const HANDLED = 'This item was handled on another device.';
const MISSING = 'This item is no longer in the Inbox.';
const READY = 'The card is ready.';
const AI_TOO = 'The AI has written a card too.';
const DISCARDED = 'Item discarded.';
/** Undo runs once the toast is gone: a discarded item can still be restored. */
const UNDO_FAILED = 'Could not undo. You can restore the item in the Library.';
const FINISH_EDIT = 'Save or cancel the edit first.';
const PICK_FIRST = 'Choose the kind of card first.';
const CHANGING = 'The AI is changing the card.';
const LEARN_TOO_HINT = 'Learn this too adds the word to your Inbox when you approve this card.';
const RELATED_FAILED = 'Could not add the related words to your Inbox.';
const relatedAdded = (count: number) =>
  `Added ${count} related ${count === 1 ? 'word' : 'words'} to your Inbox.`;
const splitDone = (count: number) =>
  `Split into ${count} questions. The AI is drafting their cards.`;

type Action = 'approve' | 'discard' | 'edit' | 'restart' | 'split';

/** Inbox item (screens.md §6): check the draft, then approve or change it. */
export function InboxItem() {
  const params = useParams<{ id: string }>();
  return (
    <Loading fallback={<ItemSkeleton />}>
      {/* Keyed: the next item gets a fresh screen, with its own choices and notices. */}
      <Show when={params.id} keyed>
        {(id: string) => <ItemScreen id={id} />}
      </Show>
    </Loading>
  );
}

/** A word family member's term as a key, so the same word marked twice counts once. */
const termKey = (term: string) => term.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The learner's topics by {@link topicKey}. Two can share a key, such as "O‘zbek" and "O'zbek"
 * made before apostrophes matched: the first counts, as the topics repository picks it
 * (data/topics.ts).
 */
function topicsByKey(topics: readonly Topic[]): Map<string, Topic> {
  const byKey = new Map<string, Topic>();
  for (const topic of topics) {
    const key = topicKey(topic.name);
    if (!byKey.has(key)) byKey.set(key, topic);
  }
  return byKey;
}

/**
 * Where to go after this item: the item below it in the list as it was when the learner
 * acted, else the newest one left, else the list.
 */
function nextPath(before: readonly Item[], after: readonly Item[], doneId: string): string {
  const open = new Set(after.map((item) => item.id));
  open.delete(doneId);
  const index = before.findIndex((item) => item.id === doneId);
  const next =
    before.slice(index + 1).find((item) => open.has(item.id)) ??
    after.find((item) => open.has(item.id));
  return next ? `/inbox/${encodeURIComponent(next.id)}` : '/inbox';
}

/**
 * State that belongs to one draft, such as the learner's edits and choices: kept with the
 * revision it was set for, and back to `initial` once the item shows another revision. So a
 * new draft and its fresh state show in the same update, where an effect would clear the
 * state one update late and the screen would show the new draft with the old choices.
 */
function createDraftState<T>(revision: () => number | undefined, initial: T) {
  const [stored, setStored] = createSignal<{ revision: number | undefined; value: T } | null>(
    null,
    { ownedWrite: true },
  );
  const get = (): T => {
    const current = stored();
    return current !== null && current.revision === revision() ? current.value : initial;
  };
  const set = (value: T) => setStored({ revision: untrack(revision), value });
  return [get, set] as const;
}

function ItemScreen(props: { id: string }) {
  const app = useApp();
  const navigate = useNavigate();

  // The item from the Inbox listener every screen shares: no second listener, and an item
  // that another device approved or discarded leaves this list, which is how that is noticed.
  const current = createMemo(() => app.inbox().find((item) => item.id === props.id));
  // The last version seen. It stays on screen while this device approves or discards it.
  const shown = createMemo<Item | undefined>((last) => current() ?? last);
  // This device approved or discarded the item and is moving on.
  const [leaving, setLeaving] = createSignal(false);
  // A write found the item already out of the Inbox, before the listener said so.
  const [gone, setGone] = createSignal(false);
  const presence = createMemo(() => {
    if (shown() === undefined) return 'missing';
    if (leaving()) return 'open';
    return gone() || current() === undefined ? 'handled' : 'open';
  });

  const view = createMemo((): DraftView => {
    const item = shown();
    return item ? draftView(item, app.clock()) : { state: 'writing' };
  });
  const proposal = () => {
    const draft = view();
    return draft.state === 'ready' ? draft.proposal : undefined;
  };

  // What the learner does to a draft belongs to that draft: a new one (after Draft again, an
  // edit of the capture, or a change from another device) brings new suggestions, and the
  // edits and choices made for the old one no longer apply.
  const revision = () => shown()?.draft.revision;
  // The card as the learner edited it (screens.md §6, edit in place); null while it is the
  // AI's draft as it is. Edits stay on this screen and are saved with Approve.
  const [edits, setEdits] = createDraftState<CardContent | null>(revision, null);
  const [editingCard, setEditingCard] = createDraftState(revision, false);
  // Every Inbox update parses the items again: the same draft keeps its object, so the card's
  // rows, and a control focused in them, are not rebuilt.
  const draftCard = createMemo(
    () => {
      const ready = proposal();
      return ready ? contentOf(ready) : undefined;
    },
    { equals: (a, b) => a === b || (a !== undefined && b !== undefined && sameContent(a, b)) },
  );

  // Write it yourself (screens.md §6): the card the learner writes when the AI could not. It
  // stays on this screen, like edits, and is saved with Approve. A draft the AI writes later
  // never replaces it: the learner chooses which card to keep, and the other one waits.
  const [own, setOwn] = createDraftState<OwnCard | null>(revision, null);
  // The learner chose the AI's card, which arrived after they started their own.
  const [aiChosen, setAiChosen] = createDraftState(revision, false);
  const ownCard = () => {
    const mine = own();
    return mine?.kind ? mine.cards[mine.kind] : undefined;
  };
  // Their card is the one on screen. Before they pick a kind there is nothing of theirs to keep,
  // so a draft the AI writes then simply shows.
  const writingOwn = () =>
    own() !== null && !aiChosen() && (ownCard() !== undefined || draftCard() === undefined);
  /** Which card shows when both exist: the learner's own, or the AI's that came after it. */
  const both = (): 'own' | 'ai' | undefined => {
    if (ownCard() === undefined || draftCard() === undefined) return undefined;
    return aiChosen() ? 'ai' : 'own';
  };
  const card = () => (writingOwn() ? ownCard() : (edits() ?? draftCard()));
  // The AI's level, topics and split belong to its card, not to one the learner wrote.
  const suggestion = () => (writingOwn() ? undefined : proposal());
  // Checked as the editor checks it, so the hint names the field that Done goes to.
  const cardCheck = createMemo(() => {
    const shownCard = card();
    return shownCard ? checkContent(shownCard, app.settings().translationLanguages) : undefined;
  });
  const edited = () => {
    if (writingOwn()) return true;
    const mine = edits();
    const theirs = draftCard();
    return mine !== null && theirs !== undefined && !sameContent(mine, theirs);
  };
  // Parts the AI just changed (Change the card), highlighted until the learner's next edit.
  const [changed, setChanged] = createDraftState<ReadonlySet<string>>(revision, new Set());
  /** Puts a changed card on screen: the learner's own, or the AI's with their edits. */
  const replaceCard = (next: CardContent) => {
    const mine = own();
    if (mine !== null && writingOwn()) {
      setOwn({ ...mine, kind: next.kind, cards: { ...mine.cards, [next.kind]: next } });
    } else {
      setEdits(next);
    }
  };
  const edit = (next: CardContent) => {
    replaceCard(next);
    setChanged(new Set<string>());
  };

  /**
   * Write it yourself: empty fields for the item's kind, the captured text in place. An item of
   * no known kind waits for the learner to pick one.
   */
  const writeOwn = () => {
    const item = shown();
    if (item === undefined) return;
    const kind = knownKind(item);
    setOwn({
      kind,
      pick: kind === null,
      cards: kind ? { [kind]: blankCard(kind, item.text) } : {},
    });
    setAiChosen(false);
    if (kind) setEditingCard(true);
  };
  /** Another kind for their card. What they wrote for the kind they leave is kept. */
  const pickOwnKind = (kind: ItemKind) => {
    const mine = own();
    const item = shown();
    if (mine === null || item === undefined || mine.kind === kind || changing()) return;
    setOwn({ ...mine, kind, cards: { [kind]: blankCard(kind, item.text), ...mine.cards } });
    setChanged(new Set<string>());
    setEditingCard(true);
  };
  /** Cancel: their card is dropped, and the draft shows again with its own actions. */
  const cancelOwn = () => {
    if (working() !== null || changing()) return;
    setOwn(null);
    setAiChosen(false);
    setEditingCard(false);
    setChanged(new Set<string>());
  };
  /** Shows the other card, when the learner has written one and the AI has too. */
  const switchCard = () => {
    const mine = ownCard();
    if (mine === undefined || draftCard() === undefined || working() !== null || changing()) {
      return;
    }
    const toAi = !aiChosen();
    setAiChosen(toAi);
    setChanged(new Set<string>());
    // The AI's card shows as a card. Theirs opens in its fields while it still needs a change,
    // so no empty part shows as part of a card.
    const unfinished = !checkContent(mine, app.settings().translationLanguages).ok;
    setEditingCard(!toAi && unfinished);
  };

  // Ask the AI. A changed card is an edit like the learner's own, so it is saved with Approve;
  // the fields close so the highlighted parts show.
  const conversation = createConversation({
    card,
    checkedCard: () => {
      const check = cardCheck();
      return check?.ok ? check.card : undefined;
    },
    proposal: suggestion,
    onChange: (next, parts) => {
      replaceCard(next);
      setChanged(parts);
      setEditingCard(false);
    },
    onAddToNotes: (answer) => {
      const shownCard = card();
      if (shownCard) edit(withNote(shownCard, answer));
    },
    draft: revision,
  });
  const changing = () => conversation.running() === 'change';

  // Word family members to learn too (screens.md §6), by term. They are captured as their own
  // Inbox items once the card is approved.
  const [related, setRelated] = createDraftState<ReadonlySet<string>>(revision, new Set());
  const toggleRelated = (member: FamilyMember) => {
    const key = termKey(member.term);
    const next = new Set(related());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setRelated(next);
  };
  /** The marked members of the card as approved: one removed by an edit is left out. */
  const relatedTerms = (approved: CardContent): string[] => {
    if (approved.kind !== 'vocab') return [];
    const terms = new Map<string, string>();
    for (const member of approved.content.family) {
      const key = termKey(member.term);
      if (related().has(key) && !terms.has(key)) terms.set(key, member.term);
    }
    return [...terms.values()];
  };
  // The marks wait while a write runs, and while the AI changes the card: the change draws the
  // family's rows again, and focus must not sit on one when it lands.
  const familyAction = (member: FamilyMember) => (
    <Chip
      pressed={related().has(termKey(member.term))}
      aria-label={`Learn this too: ${member.term}`}
      disabled={working() !== null || changing()}
      onClick={() => toggleRelated(member)}
    >
      Learn this too
    </Chip>
  );
  /**
   * Captures the marked members after the approval. The screen has moved on by then, so the
   * result is a toast. Their ids are made once, so Try again never adds a word twice, even
   * when the first try was saved but its answer was lost.
   */
  const addRelated = async (parent: Pick<Item, 'id' | 'siblingKey'>, related: Related[]) => {
    try {
      await captureRelated(app.store, parent, related, app.now());
      showToast({ message: relatedAdded(related.length) });
    } catch {
      showToast({
        message: RELATED_FAILED,
        action: { label: 'Try again', onAction: () => void addRelated(parent, related) },
      });
    }
  };

  // Choices. Until the learner picks, they follow the AI's suggestion for the current draft.
  const [levelChoice, setLevelChoice] = createDraftState<Level | null>(revision, null);
  const level = (): Level => levelChoice() ?? suggestion()?.level ?? 'recognize';
  const [topicChoice, setTopicChoice] = createDraftState<ReadonlySet<string> | null>(
    revision,
    null,
  );
  // Names the learner typed. They stay pressed when a new draft arrives.
  const [newTopics, setNewTopics] = createSignal<readonly string[]>([]);

  // The draft was restarted while open. A restart from this device is expected; any other
  // came from another device, and the learner should know the draft is new.
  const [changedElsewhere, setChangedElsewhere] = createSignal(false, { ownedWrite: true });
  // A draft that finishes while the learner waits is announced, with what it was when it
  // arrived: switching between the learner's card and the AI's later is not news.
  const [arrival, setArrival] = createSignal<string | null>(null, { ownedWrite: true });
  const noteChangedElsewhere = () => {
    setChangedElsewhere(true);
    // The news is now the change, until the new draft is ready.
    setArrival(null);
  };
  let ownRestart = false;
  createEffect(
    () => current()?.draft.revision,
    (revision, previous) => {
      if (revision === undefined || previous === undefined || revision === previous) return;
      if (ownRestart) ownRestart = false;
      else noteChangedElsewhere();
    },
  );
  createEffect(
    () => ({ state: view().state, mine: ownCard() !== undefined }),
    (now, before) => {
      // Only a change of state is news; the learner's card coming or going is not.
      if (before !== undefined && now.state === before.state) return;
      const arrived = now.state === 'ready' && before !== undefined;
      setArrival(arrived ? (now.mine ? AI_TOO : READY) : null);
    },
  );
  const announcement = () => {
    if (presence() === 'handled') return HANDLED;
    if (presence() === 'missing') return MISSING;
    return arrival() ?? (changedElsewhere() ? CHANGED : '');
  };
  const topicChoices = createMemo((): TopicChoice[] => {
    const byKey = new Map<string, TopicChoice>();
    const add = (name: string) => {
      const key = topicKey(name);
      if (!byKey.has(key)) byKey.set(key, { key, name: tidyTopicName(name) });
    };
    // Suggested and new ones first: they start pressed. Then the learner's other topics. A
    // name that matches one of theirs (domain/topics.ts) shows as theirs.
    const theirs = topicsByKey(app.topics());
    for (const name of [...(suggestion()?.topics ?? []), ...newTopics()]) {
      add(theirs.get(topicKey(name))?.name ?? name);
    }
    for (const topic of app.topics()) add(topic.name);
    return [...byKey.values()];
  });
  const selected = createMemo((): ReadonlySet<string> => {
    const names = new Map(app.topics().map((topic) => [topic.id, topic.name]));
    const kept = (shown()?.topicIds ?? []).flatMap((id) => names.get(id) ?? []);
    const chosen =
      topicChoice() ?? [...(suggestion()?.topics ?? []), ...kept, ...newTopics()].map(topicKey);
    // Only topics on screen count: one deleted on another device is neither shown nor saved.
    const shownKeys = new Set(topicChoices().map((topic) => topic.key));
    return new Set([...chosen].filter((key) => shownKeys.has(key)));
  });
  const toggleTopic = (topic: TopicChoice) => {
    const next = new Set(selected());
    if (next.has(topic.key)) next.delete(topic.key);
    else next.add(topic.key);
    setTopicChoice(next);
  };
  const addTopic = (name: string) => {
    const key = topicKey(name);
    if (key === '') return;
    if (!topicChoices().some((topic) => topic.key === key)) {
      setNewTopics((names) => [...names, tidyTopicName(name)]);
    }
    setTopicChoice(new Set([...selected(), key]));
  };

  /**
   * The chosen topics: ids of the learner's own, and names of new ones. A new topic is created
   * with the approval, in its transaction, so a refused approval leaves no empty topic.
   */
  const chosenTopics = (): Pick<Approval, 'topicIds' | 'newTopics'> => {
    const known = app.topics();
    const theirs = topicsByKey(known);
    const topicIds: string[] = [];
    const names: string[] = [];
    for (const topic of topicChoices()) {
      if (!selected().has(topic.key)) continue;
      const id = theirs.get(topic.key)?.id;
      if (id === undefined) names.push(topic.name);
      else topicIds.push(id);
    }
    return { topicIds, newTopics: { names, known } };
  };

  // Writes. One at a time: a second press while one runs does nothing.
  const [editing, setEditing] = createSignal<CaptureFields | null>(null);
  const [working, setWorking] = createSignal<Action | null>(null);
  // Read by the handlers: the signal shows a new value only after the next flush.
  let inFlight = false;
  // Once the item is gone, the screen shows "handled" and no control can start a write: the
  // controls are removed and the shortcut goes with `approvable`.
  const idle = () => !inFlight && app.online();

  /**
   * Runs a write and explains a failure. Resolves true when it succeeded. The controls turn off
   * while it runs, which takes focus from the one in use, such as a field the learner approved
   * from with ⌘/Ctrl+Enter: after a failure, focus goes back to it.
   */
  const attempt = async (action: Action, write: () => Promise<unknown>): Promise<boolean> => {
    const focused = document.activeElement;
    inFlight = true;
    setWorking(action);
    let done = false;
    try {
      await write();
      done = true;
    } catch (error) {
      if (error instanceof NotInInboxError) setGone(true);
      else if (error instanceof DraftChangedError) noteChangedElsewhere();
      else showToast({ message: SAVE_FAILED });
    } finally {
      inFlight = false;
      setWorking(null);
    }
    if (!done) {
      // The controls are on again now, so focus can go back.
      flush();
      const lost = document.activeElement === null || document.activeElement === document.body;
      if (lost && focused instanceof HTMLElement && focused.isConnected) focused.focus();
    }
    return done;
  };

  const approvable = () =>
    presence() === 'open' &&
    cardCheck()?.ok === true &&
    app.online() &&
    editing() === null &&
    !changing();

  /** Moves on once this item left the Inbox. Back then skips the item, which is gone. */
  const leave = (before: readonly Item[], doneId: string) =>
    navigate(nextPath(before, app.inbox(), doneId), { replace: true });

  const approve = async () => {
    const item = current();
    const check = cardCheck();
    if (!idle() || !approvable() || item === undefined || !check?.ok) return;
    const before = app.inbox();
    const approval: Approval = {
      // The card as the learner sees it, with their edits, tidied (domain/edit.ts).
      approved: check.card,
      level: level(),
      ...chosenTopics(),
      // The revision on screen: approval is refused if the stored draft has moved on since.
      revision: item.draft.revision,
    };
    setLeaving(true);
    const done = await attempt('approve', async () => {
      const schedulers = await resolve(() => app.practice.schedulers());
      await approveItem(
        app.store,
        item.id,
        approval,
        app.settings().retention,
        schedulers,
        app.now(),
      );
    });
    if (!done) {
      setLeaving(false);
      return;
    }
    leave(before, item.id);
    const related = relatedTerms(check.card).map((term) => ({ id: newItemId(app.store), term }));
    if (related.length > 0) void addRelated(item, related);
  };

  /** The parts the AI proposes for a question that asks several things. */
  const splitParts = () => {
    const ready = suggestion();
    return ready?.kind === 'question' ? ready.split : undefined;
  };

  // Split: the parts replace the item, and the first one opens in its place. Edits, choices
  // and marks belong to the question as one, so they go with it.
  const [opening, setOpening] = createSignal<string | null>(null);
  const split = async () => {
    const item = current();
    const parts = splitParts();
    // The capture edit would be lost with the item; a change would land on a card now gone.
    const busy = editing() !== null || conversation.changing();
    if (!idle() || busy || item === undefined || parts === undefined) return;
    setLeaving(true);
    let ids: string[] = [];
    const done = await attempt('split', async () => {
      ids = await splitItem(app.store, item.id, parts, item.draft.revision, app.now());
    });
    if (!done) {
      setLeaving(false);
      return;
    }
    // Still busy until the first part opens, so nothing else starts on the item now gone.
    inFlight = true;
    setWorking('split');
    setOpening(ids[0] ?? null);
    showToast({ message: splitDone(ids.length) });
  };
  // The first part opens once the Inbox listener has it: before that, its address would say
  // that the item is not in the Inbox.
  createEffect(
    () => {
      const id = opening();
      return id !== null && app.inbox().some((entry) => entry.id === id) ? id : null;
    },
    (id) => {
      if (id !== null) navigate(`/inbox/${encodeURIComponent(id)}`, { replace: true });
    },
  );

  const undoDiscard = (itemId: string) => {
    resolve(() => app.practice.schedulers())
      .then((schedulers) =>
        restoreItem(app.store, itemId, app.settings().retention, schedulers, app.now()),
      )
      .catch(() => showToast({ message: UNDO_FAILED }));
  };

  const discard = async () => {
    const item = current();
    if (!idle() || item === undefined) return;
    const before = app.inbox();
    setLeaving(true);
    const done = await attempt('discard', () => discardItem(app.store, item.id, app.now()));
    if (!done) {
      setLeaving(false);
      return;
    }
    showToast({
      message: DISCARDED,
      action: { label: 'Undo', onAction: () => undoDiscard(item.id) },
    });
    leave(before, item.id);
  };

  /** Edit, Change kind and Draft again restart the draft from this device. */
  const restartWith = async (
    action: 'edit' | 'restart',
    write: () => Promise<void>,
  ): Promise<boolean> => {
    if (!idle()) return false;
    ownRestart = true;
    const done = await attempt(action, write);
    // The learner acted on the new draft; after a failed restart the notice still holds.
    if (done) setChangedElsewhere(false);
    else ownRestart = false;
    return done;
  };
  const draftAgain = () => restartWith('restart', () => redraft(app.store, props.id, app.now()));
  const changeKind = (kind: ItemKind) =>
    restartWith('restart', () => setKind(app.store, props.id, kind, app.now()));

  const menu = (): MenuItem[] => {
    const item = shown();
    const disabled = !app.online() || working() !== null;
    const discardEntry: MenuItem = {
      label: 'Discard',
      icon: 'trash',
      danger: true,
      disabled,
      onSelect: () => void discard(),
    };
    // A new draft would drop the learner's card without a word: while they have one, Cancel
    // drops it first, and these come back.
    if (writingOwn() || ownCard() !== undefined) return [discardEntry];
    const kind = item ? knownKind(item) : null;
    return [
      ...ITEM_KINDS.filter((other) => other !== kind).map(
        (other): MenuItem => ({
          label: `Change kind to ${KIND_LABELS[other]}`,
          icon: 'tag',
          disabled,
          onSelect: () => void changeKind(other),
        }),
      ),
      { label: 'Draft again', icon: 'refresh', disabled, onSelect: () => void draftAgain() },
      discardEntry,
    ];
  };

  // ⌘/Ctrl+Enter approves, even from a text field: the one shortcut that works while typing
  // (screens.md §1, §10). Not from a sheet or a menu, which sit above the screen.
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
    if (event.defaultPrevented || event.repeat || event.isComposing) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
    event.preventDefault();
    void approve();
  };
  createEffect(approvable, (ready) => {
    if (!ready) return;
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  /** Why Split waits. The Approve hint says when the AI is changing the card. */
  const splitHint = () => {
    if (!app.online()) return needsConnection('Splitting');
    return editing() !== null ? FINISH_EDIT : undefined;
  };

  const hint = () => {
    if (!app.online()) return needsConnection('Approving');
    if (editing() !== null) return FINISH_EDIT;
    if (changing()) return CHANGING;
    if (writingOwn() && ownCard() === undefined) return PICK_FIRST;
    // The first thing to fix, as its field says it.
    return fixCardHint(cardCheck());
  };

  return (
    <div class={styles.page}>
      <p class="visually-hidden" role="status">
        {announcement()}
      </p>
      <Switch>
        <Match when={presence() === 'missing'}>
          <Gone title={MISSING} />
        </Match>
        <Match when={presence() === 'handled'}>
          <Gone title={HANDLED} />
        </Match>
        <Match when={shown()}>
          {(item) => (
            <Columns
              aside={
                <div class={styles.decide}>
                  <Show when={card()}>
                    {(shownCard) => (
                      <DecideChoices
                        kind={shownCard().kind}
                        level={level()}
                        onLevel={setLevelChoice}
                        topics={topicChoices()}
                        selected={selected()}
                        onToggleTopic={toggleTopic}
                        onNewTopic={addTopic}
                      />
                    )}
                  </Show>
                  <ActionBar
                    menu={menu()}
                    approving={working() === 'approve'}
                    canApprove={approvable() && working() === null}
                    hint={hint()}
                    onApprove={() => void approve()}
                  />
                </div>
              }
            >
              <CaptureSection
                item={item()}
                editing={editing()}
                onEdit={() => setEditing(captureFields(item()))}
                onCancel={() => setEditing(null)}
                onSave={async (capture) => {
                  const saved = await restartWith('edit', () =>
                    editCapture(app.store, props.id, capture, app.now()),
                  );
                  if (saved) setEditing(null);
                  return saved;
                }}
                saving={working() === 'edit'}
                online={app.online()}
              />
              <DraftSection
                view={view()}
                card={card()}
                editing={editingCard()}
                edited={edited()}
                valid={cardCheck()?.ok === true}
                locked={working() !== null || changing()}
                changed={changed()}
                familyAction={familyAction}
                familyHint={LEARN_TOO_HINT}
                onEdit={() => setEditingCard(true)}
                onDone={() => setEditingCard(false)}
                onChange={edit}
                changedElsewhere={changedElsewhere()}
                retrying={working() === 'restart'}
                online={app.online()}
                onRetry={() => void draftAgain()}
                own={
                  writingOwn()
                    ? { kind: own()?.kind ?? null, pick: own()?.pick ?? false }
                    : undefined
                }
                onWriteOwn={writeOwn}
                onOwnKind={pickOwnKind}
                onCancelOwn={cancelOwn}
                both={both()}
                onSwitch={switchCard}
              >
                <Show when={splitParts()}>
                  {(parts) => (
                    <SplitOffer
                      parts={parts()}
                      splitting={working() === 'split'}
                      disabled={working() !== null || editing() !== null || changing()}
                      hint={splitHint()}
                      online={app.online()}
                      onSplit={() => void split()}
                    />
                  )}
                </Show>
              </DraftSection>
              <Show when={card()}>
                <AskSection
                  conversation={conversation}
                  canChange={cardCheck()?.ok === true}
                  disabled={working() !== null}
                  online={app.online()}
                />
              </Show>
            </Columns>
          )}
        </Match>
      </Switch>
    </div>
  );
}

/**
 * The card the learner writes themselves. `kind` is null until they pick one; `pick` says that
 * the item's kind was not known, so they choose it. `cards` keeps what they wrote for each kind
 * they tried, so going back to one loses nothing.
 */
interface OwnCard {
  kind: ItemKind | null;
  pick: boolean;
  cards: Partial<Record<ItemKind, CardContent>>;
}

/** The item is not here to process: say why, and lead back to the list. */
function Gone(props: { title: string }) {
  return (
    <EmptyState
      icon="inbox"
      title={props.title}
      action={
        <ButtonLink
          href="/inbox"
          variant="secondary"
          icon="arrow-left"
          ref={(link: HTMLAnchorElement) => {
            // The control that had focus left with the item; start from the way back.
            queueMicrotask(() => {
              if (document.activeElement === document.body) link.focus();
            });
          }}
        >
          Back to Inbox
        </ButtonLink>
      }
    />
  );
}

/** The screen while the Inbox loads: the capture, the card, and the panel beside it. */
function ItemSkeleton() {
  return (
    <div class={styles.page} aria-busy="true">
      <span class="visually-hidden" role="status">
        Loading
      </span>
      <Columns
        aside={
          <Surface>
            <div class={styles.skeleton}>
              <Skeleton width="30%" />
              <Skeleton height="var(--size-control)" />
              <Skeleton height="var(--size-button)" class={styles.gapAbove} />
            </div>
          </Surface>
        }
      >
        <div class={styles.skeleton}>
          <Skeleton width="25%" height="var(--text-small)" />
          <Skeleton width="60%" height="var(--text-lead)" />
        </div>
        <CardPanel>
          <CardSkeleton />
        </CardPanel>
      </Columns>
    </div>
  );
}
