import {
  type DocumentReference,
  doc,
  documentId,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  type Transaction,
  where,
} from 'firebase/firestore';
import * as v from 'valibot';
import { checkCapture } from '~/domain/capture';
import { cardChanges, type ExistingCard, retentionFor, templatesFor } from '~/domain/cards';
import { CONTENT_SCHEMAS, LIST_LIMITS } from '~/domain/content';
import { NEW_DRAFT, restart } from '~/domain/draft';
import { type CaptureSource, type ItemKind, type Level, LIMITS } from '~/domain/model';
import type { Schedulers } from '~/domain/scheduler';
import type { Settings } from '~/domain/settings';
import { cutText } from '~/domain/text';
import { WRITES_PER_BATCH, writeInBatches } from './batch';
import { readDoc } from './convert';
import { listOf } from './copies';
import { parseDocs, queryStream, type Source, snapshotStream } from './live';
import { type Item, itemContent, type KindContent, parseItem, type Topic } from './schemas';
import { cardId, cardRef, itemRef, itemsRef, type UserStore } from './store';
import { topicIdsIn } from './topics';

/**
 * Items and the cards that follow them (architecture.md §3). A change to an existing item is a
 * transaction that reads the stored item and decides from it, never from the caller's copy,
 * which may be old: the phone and the laptop change the same items. An item and its cards
 * change together, so they never disagree.
 */

/** Items in one status, newest first. The Inbox is `inbox`; the Library shows the others. */
export function itemsStream(store: UserStore, status: Item['status']): Source<Item[]> {
  return queryStream(
    query(itemsRef(store), where('status', '==', status), orderBy('createdAt', 'desc')),
    parseItem,
  );
}

/** The statuses the Library shows: approved items, and archived ones (discarded ones too). */
export type LibraryStatus = Exclude<Item['status'], 'inbox'>;

/** A page of the Library: its newest items, and whether older ones follow. */
export interface LibraryPage {
  /** Newest first, at most the number asked for. A damaged document is left out. */
  items: Item[];
  /**
   * How many documents the page read, damaged ones too. A page with fewer items than asked
   * for is still full when it read as many documents.
   */
  read: number;
  /** True when the status has older items than these. */
  more: boolean;
}

/**
 * The newest `count` items in a Library status, newest first, followed live (ADR 0008: one
 * page of the library). One item more than asked is read to know whether older ones follow.
 * Show more asks for a longer page: a new listener, which reads its whole result once. `all`
 * follows every item of the status, for a search that looks through all of them.
 */
export function libraryStream(
  store: UserStore,
  status: LibraryStatus,
  count: number | 'all',
): Source<LibraryPage> {
  const newest = query(
    itemsRef(store),
    where('status', '==', status),
    orderBy('createdAt', 'desc'),
  );
  if (count === 'all') {
    return snapshotStream(newest, (snapshot) => ({
      items: parseDocs(snapshot.docs, parseItem),
      read: snapshot.size,
      more: false,
    }));
  }
  return snapshotStream(query(newest, limit(count + 1)), (snapshot) => {
    const docs = snapshot.docs.slice(0, count);
    return { items: parseDocs(docs, parseItem), read: docs.length, more: snapshot.size > count };
  });
}

/**
 * A page as this device stored it (copies.ts), or null when it cannot be shown. An empty page is
 * not shown either: that a Library is empty is for the server to say.
 */
export function parseLibraryPage(stored: unknown): LibraryPage | null {
  const page = v.safeParse(StoredPage, stored);
  if (!page.success) return null;
  const items = listOf(parseItem)(page.output.items);
  return items === null || items.length === 0 ? null : { ...page.output, items };
}

const StoredPage = v.object({ items: v.array(v.unknown()), read: v.number(), more: v.boolean() });

/**
 * One item, followed live; null when it does not exist, was deleted or is damaged. Followed as
 * a query for its id, so that, as for lists, the first value waits for the server: an item
 * missing from the local cache never reads as gone.
 */
export function itemStream(store: UserStore, itemId: string): Source<Item | null> {
  return snapshotStream(
    query(itemsRef(store), where(documentId(), '==', itemId)),
    (snapshot) => parseDocs(snapshot.docs, parseItem)[0] ?? null,
  );
}

/** Firestore's `in` filter compares with at most 30 values. */
const IN_LIMIT = 30;

/**
 * The items with these ids, read once, for the cards of a practice session. An id with no
 * item, or a damaged one, is left out. The read goes to the server and fails without it, so
 * a session never starts from a partial copy in the cache (ADR 0008).
 */
export async function readItems(store: UserStore, itemIds: readonly string[]): Promise<Item[]> {
  const ids = [...new Set(itemIds)];
  const groups = Array.from({ length: Math.ceil(ids.length / IN_LIMIT) }, (_, index) =>
    ids.slice(index * IN_LIMIT, (index + 1) * IN_LIMIT),
  );
  const snapshots = await Promise.all(
    groups.map((group) =>
      getDocsFromServer(query(itemsRef(store), where(documentId(), 'in', group))),
    ),
  );
  return snapshots.flatMap((snapshot) =>
    snapshot.docs.flatMap((item) => readDoc(item, parseItem) ?? []),
  );
}

export interface Capture {
  text: string;
  source: CaptureSource;
  context?: { sentence?: string | undefined; source?: string | undefined } | undefined;
  /** The kind the learner chose while capturing; null or left out lets the AI decide. */
  kind?: ItemKind | null | undefined;
}

/** Captured text that cannot be saved; `reason` picks the message. */
export class CaptureError extends Error {
  constructor(readonly reason: 'empty' | 'too-long') {
    super(`The captured text is ${reason === 'empty' ? 'empty' : 'too long'}`);
    this.name = 'CaptureError';
  }
}

/** The text cleaned and checked as capture checks it (domain/capture.ts). */
function checkedText(text: string): string {
  const check = checkCapture(text);
  if (!check.ok) throw new CaptureError(check.reason);
  return check.text;
}

/** The context, cut to the lengths the rules accept. */
function checkedContext(context: Capture['context']): { sentence?: string; source?: string } {
  const checked: { sentence?: string; source?: string } = {};
  if (context?.sentence !== undefined) {
    checked.sentence = cutText(context.sentence, LIMITS.contextSentence);
  }
  if (context?.source !== undefined) {
    checked.source = cutText(context.source, LIMITS.contextSource);
  }
  return checked;
}

/** Topic ids without blanks or repeats, at most the limit per item. */
function checkedTopics(topicIds: readonly string[]): string[] {
  return [...new Set(topicIds.filter((id) => id !== ''))].slice(0, LIMITS.topicsPerItem);
}

/** Topics for an item: the learner's own by id, and topics by name that may not exist yet. */
interface ChosenTopics {
  ids: string[];
  names: readonly string[];
  known: readonly Topic[];
}

function chooseTopics(
  topicIds: readonly string[],
  newTopics: { names: readonly string[]; known: readonly Topic[] } | undefined,
): ChosenTopics {
  const ids = checkedTopics(topicIds);
  // Names beyond the limit would only make topics the item does not get.
  const names = newTopics?.names.slice(0, LIMITS.topicsPerItem - ids.length) ?? [];
  return { ids, names, known: newTopics?.known ?? [] };
}

/**
 * The ids of chosen topics, without a topic that was deleted. A name uses the known topic with
 * the same name, ignoring case, or becomes a new topic in the caller's transaction
 * (topicIdsIn). It reads the topics, so call it after the transaction's other reads and before
 * its writes.
 */
async function topicIdsFor(
  tx: Transaction,
  store: UserStore,
  chosen: ChosenTopics,
  now: Date,
): Promise<string[]> {
  return checkedTopics(await topicIdsIn(tx, store, chosen, now));
}

function newItem(
  capture: Capture,
  ids: { id: string; parentId: string | null; siblingKey?: string },
  now: Date,
) {
  return {
    kind: capture.kind ?? null,
    lang: 'en',
    text: checkedText(capture.text),
    source: capture.source,
    context: checkedContext(capture.context),
    topicIds: [],
    status: 'inbox',
    draft: NEW_DRAFT,
    content: null,
    contentVersion: 1,
    level: null,
    parentId: ids.parentId,
    siblingKey: ids.siblingKey ?? ids.id,
    createdAt: now,
    updatedAt: now,
    approvedAt: null,
  };
}

/**
 * Saves a capture to the Inbox, under a new id; the draft worker picks it up. A kind chosen at
 * capture is stored in the same write, so the first draft is already written for it. Listeners
 * on this device show the item at once. Throws {@link CaptureError} for empty or too long text.
 */
export async function captureItem(
  store: UserStore,
  capture: Capture,
  now: Date,
  itemId = newItemId(store),
): Promise<string> {
  await setDoc(itemRef(store, itemId), newItem(capture, { id: itemId, parentId: null }, now));
  return itemId;
}

/** A capture as the Inbox shows it before the server has it; null when it cannot be saved. */
export function capturedItem(itemId: string, capture: Capture, now: Date): Item | null {
  return parseItem(itemId, newItem(capture, { id: itemId, parentId: null }, now));
}

/** Related terms as the Inbox shows them before the server has them ({@link captureRelated}). */
export function relatedItems(parent: Parent, related: readonly Related[], now: Date): Item[] {
  return related.flatMap(({ id, term }) => parseItem(id, relatedItem(parent, id, term, now)) ?? []);
}

/** A new item id, made on this device, for {@link captureOnce}. */
export function newItemId(store: UserStore): string {
  return doc(itemsRef(store)).id;
}

/**
 * Saves a capture under an id made in advance with {@link newItemId}, at most once: when an
 * item with that id exists, nothing is written. The share target saves this way, so saving
 * the same share again (after a reload, or from Back) never makes a second item. A plain set
 * would not do: on an existing id the rules treat it as an update, which can pass and would
 * start the item's draft over. Throws {@link CaptureError} for empty or too long text.
 */
export async function captureOnce(
  store: UserStore,
  itemId: string,
  capture: Capture,
  now: Date,
): Promise<void> {
  const data = newItem(capture, { id: itemId, parentId: null }, now);
  await runTransaction(store.db, async (tx) => {
    const ref = itemRef(store, itemId);
    if ((await tx.get(ref)).exists()) return;
    tx.set(ref, data);
  });
}

/** Saves new Inbox items in batches; checks every capture before the first write. */
async function captureAll(
  store: UserStore,
  captures: readonly Capture[],
  now: Date,
): Promise<string[]> {
  const items = captures.map((capture) => {
    const ref = doc(itemsRef(store));
    return { ref, data: newItem(capture, { id: ref.id, parentId: null }, now) };
  });
  const groups = items.map((item) => [item]);
  await writeInBatches(store, groups, (batch, item) => batch.set(item.ref, item.data));
  return items.map((item) => item.ref.id);
}

/**
 * "Paste many": one item per text, in order. The texts are saved in batches (batch.ts). When
 * a later batch fails, the earlier ones stay saved and a `PartialSaveError` says how many; the
 * items are independent, so the rest can simply be saved again.
 */
export function captureMany(
  store: UserStore,
  texts: readonly string[],
  now: Date,
): Promise<string[]> {
  const captures = texts.map((text): Capture => ({ text, source: 'text' }));
  return captureAll(store, captures, now);
}

/** A related term to capture, under an id made in advance with {@link newItemId}. */
export interface Related {
  id: string;
  term: string;
}

/** The item that related terms came from. */
type Parent = Pick<Item, 'id' | 'siblingKey'>;

function relatedItem(parent: Parent, id: string, term: string, now: Date) {
  const group = { parentId: parent.id, siblingKey: parent.siblingKey };
  return newItem({ text: term, source: 'text' }, { id, ...group }, now);
}

/**
 * "Learn this too": captures related terms as their own items. They are siblings of the
 * parent, so a session never shows a word next to the word it came from. All are saved in one
 * transaction, each at most once, as {@link captureOnce} saves: an id that exists is left as
 * it is. So saving them again after an error whose write was in fact stored adds nothing
 * twice. Throws {@link CaptureError} for an empty or too long term, before any write.
 */
export async function captureRelated(
  store: UserStore,
  parent: Parent,
  related: readonly Related[],
  now: Date,
): Promise<void> {
  // A word's family has at most 12 members; one transaction stays within the rules' limit.
  if (related.length > WRITES_PER_BATCH) throw new Error('Too many related terms at once.');
  const items = related.map(({ id, term }) => ({
    ref: itemRef(store, id),
    data: relatedItem(parent, id, term, now),
  }));
  await runTransaction(store.db, async (tx) => {
    const stored = await Promise.all(items.map((item) => tx.get(item.ref)));
    items.forEach((item, index) => {
      if (!stored[index]?.exists()) tx.set(item.ref, item.data);
    });
  });
}

const OTHER_KIND = 'The item has a different kind now.';
const NOT_APPROVED = 'The item was never approved.';

/**
 * The item left the Inbox before this change: another device approved, discarded or deleted it
 * (Undo of a capture) first. The app says the item was handled elsewhere, instead of asking to
 * try again.
 */
export class NotInInboxError extends Error {
  constructor() {
    super('The item is no longer in the Inbox.');
    this.name = 'NotInInboxError';
  }
}

/**
 * The learner approved a draft that is no longer the stored one: the capture was edited, its
 * kind changed or it was drafted again, on this or another device.
 */
export class DraftChangedError extends Error {
  constructor() {
    super('This item changed on another device. Check the new draft.');
    this.name = 'DraftChangedError';
  }
}

type ItemChange<T> = (tx: Transaction, ref: DocumentReference, item: Item) => Promise<T> | T;

const itemGone = () => new Error('The item no longer exists.');

/** Reads an item inside a transaction; fails when it was deleted meanwhile or is damaged. */
async function readItem(
  tx: Transaction,
  ref: DocumentReference,
  missing: () => Error,
): Promise<Item> {
  const snapshot = await tx.get(ref);
  if (!snapshot.exists()) throw missing();
  const item = readDoc(snapshot, parseItem);
  if (!item) throw new Error('The item is damaged and cannot be changed.');
  return item;
}

/** Runs `change` on the item as it is stored now, in one transaction. */
function changeItem<T>(
  store: UserStore,
  itemId: string,
  change: ItemChange<T>,
  missing: () => Error = itemGone,
): Promise<T> {
  return runTransaction(store.db, async (tx) => {
    const ref = itemRef(store, itemId);
    return change(tx, ref, await readItem(tx, ref, missing));
  });
}

/**
 * Runs `change` on an item that is still in the Inbox. Throws {@link NotInInboxError} when
 * another device approved, discarded or deleted it first.
 */
function changeInInbox<T>(store: UserStore, itemId: string, change: ItemChange<T>): Promise<T> {
  return changeItem(
    store,
    itemId,
    (tx, ref, item) => {
      if (item.status !== 'inbox') throw new NotInInboxError();
      return change(tx, ref, item);
    },
    () => new NotInInboxError(),
  );
}

/**
 * Changes fields of an item that is still in the Inbox. Writes back the topics as read, which
 * drops a damaged topic id the rules would otherwise refuse.
 */
function changeInboxItem(
  store: UserStore,
  itemId: string,
  fields: (item: Item) => Record<string, unknown>,
  now: Date,
): Promise<void> {
  return changeInInbox(store, itemId, (tx, ref, item) => {
    tx.update(ref, { topicIds: item.topicIds, ...fields(item), updatedAt: now });
  });
}

/**
 * Undo of a capture: deletes an Inbox item. Rules allow deleting only items that were never
 * approved. Does nothing when the item is already gone.
 */
export async function removeItem(store: UserStore, itemId: string): Promise<void> {
  await runTransaction(store.db, async (tx) => {
    const ref = itemRef(store, itemId);
    const snapshot = await tx.get(ref);
    if (!snapshot.exists()) return;
    if (snapshot.get('status') !== 'inbox' || snapshot.get('approvedAt') !== null) {
      throw new NotInInboxError();
    }
    tx.delete(ref);
  });
}

/**
 * Changes what was captured, and drafts it again. Inbox only. Throws {@link CaptureError} for
 * empty or too long text.
 */
export async function editCapture(
  store: UserStore,
  itemId: string,
  capture: Pick<Capture, 'text' | 'context'>,
  now: Date,
): Promise<void> {
  const text = checkedText(capture.text);
  const context = checkedContext(capture.context);
  await changeInboxItem(
    store,
    itemId,
    (item) => ({ text, context, draft: restart(item.draft) }),
    now,
  );
}

/** Sets the kind before approval (the AI guessed wrong), and drafts it again. Inbox only. */
export function setKind(
  store: UserStore,
  itemId: string,
  kind: ItemKind,
  now: Date,
): Promise<void> {
  return changeInboxItem(store, itemId, (item) => ({ kind, draft: restart(item.draft) }), now);
}

/**
 * Asks for a new draft: Retry after a failure, or Draft again. Inbox only: an approved item
 * keeps its draft as a record of how its card was made.
 */
export function redraft(store: UserStore, itemId: string, now: Date): Promise<void> {
  return changeInboxItem(store, itemId, (item) => ({ draft: restart(item.draft) }), now);
}

/** Moves an Inbox item out of the way without approving it. It can be restored. */
export function discardItem(store: UserStore, itemId: string, now: Date): Promise<void> {
  return changeInboxItem(store, itemId, () => ({ status: 'archived' }), now);
}

/**
 * Split: replaces an Inbox question that asks several things with one Inbox question per
 * part, each drafted on its own, in one transaction, so the Inbox never holds both or neither.
 * The parts keep the capture's source, context and topics, and take its place in the Inbox,
 * in order. They also take its place in its sibling group (learning-model.md §3), so they are
 * siblings of each other and of any item the question was a sibling of; the group's key may
 * name the question, which no longer exists. `revision` is the draft the learner saw, as for
 * approval.
 * Returns the parts' ids, in order. Throws {@link NotInInboxError} and
 * {@link DraftChangedError} as approval does, and {@link CaptureError} for a part that is
 * empty or too long.
 */
export async function splitItem(
  store: UserStore,
  itemId: string,
  parts: readonly string[],
  revision: number,
  now: Date,
): Promise<string[]> {
  if (parts.length < 2) throw new Error('A split needs at least two parts.');
  // The most a draft proposes, which keeps the transaction within the rules' limit.
  if (parts.length > LIST_LIMITS.split.max) throw new Error('A split has too many parts.');
  const texts = parts.map(checkedText);
  const refs = texts.map(() => doc(itemsRef(store)));
  await changeInInbox(store, itemId, (tx, ref, item) => {
    if (item.draft.revision !== revision) throw new DraftChangedError();
    refs.forEach((partRef, index) => {
      const capture: Capture = {
        text: texts[index] as string,
        source: item.source,
        context: item.context,
        kind: 'question',
      };
      const group = { parentId: item.parentId, siblingKey: item.siblingKey };
      tx.set(partRef, {
        ...newItem(capture, { id: partRef.id, ...group }, now),
        topicIds: item.topicIds,
        // Newest first: the parts stand where the question stood, the first one on top.
        createdAt: new Date(item.createdAt.getTime() - index),
      });
    });
    tx.delete(ref);
  });
  return refs.map((partRef) => partRef.id);
}

/**
 * Replaces an approved item's content: the learner's edit in the Library, or its Undo. Active
 * and archived items alike. Returns the content it replaced, as stored (null when that could
 * not be read), so Undo can put back exactly that, even when another device changed it after
 * this screen read it. Fails when the item was never approved, or has another kind, so content
 * never mismatches its item's cards. Nothing on the cards comes from the content, so they stay
 * as they are.
 */
export async function updateContent(
  store: UserStore,
  itemId: string,
  approved: KindContent,
  now: Date,
): Promise<KindContent | null> {
  const content = v.parse(CONTENT_SCHEMAS[approved.kind], approved.content);
  return changeItem(store, itemId, (tx, ref, item) => {
    if (item.approvedAt === null) throw new Error(NOT_APPROVED);
    if (item.kind !== approved.kind) throw new Error(OTHER_KIND);
    tx.update(ref, { content, topicIds: item.topicIds, updatedAt: now });
    return itemContent(item);
  });
}

/** What card sync needs to know about an approved item. */
interface CardOwner {
  id: string;
  kind: ItemKind;
  level: Level;
  siblingKey: string;
}

/**
 * Every card an item of this kind can have, read inside a transaction. A card that exists
 * counts even when it no longer passes its schema: it is changed field by field, never
 * created again, so it keeps its creation time and history.
 */
async function readCards(
  tx: Transaction,
  store: UserStore,
  item: CardOwner,
): Promise<ExistingCard[]> {
  const templates = templatesFor(item.kind, 'master');
  const snapshots = await Promise.all(
    templates.map((template) => tx.get(cardRef(store, item.id, template))),
  );
  return templates.flatMap((template, index) => {
    const snapshot = snapshots[index];
    if (!snapshot?.exists()) return [];
    return [{ template, suspended: snapshot.get('suspended') === true }];
  });
}

interface CardTarget {
  item: CardOwner;
  topicIds: readonly string[];
  active: boolean;
  /** The memory target of the item's level now, stored on the cards this creates. */
  retention: number;
}

/**
 * Brings an item's cards in line with its kind, level and status: creates the missing ones,
 * suspends the ones it no longer needs, resumes the ones it needs again, and copies the
 * topics to all of them.
 *
 * A card's `retention` is the memory target its last review used, so only a new card gets
 * the current one. Grading takes the target from the item's level and Settings at the time
 * of the review (learning-model.md §4), so a new level or target applies to every card from
 * its next review, whatever its stored `retention` says.
 */
async function syncCards(
  tx: Transaction,
  store: UserStore,
  existing: readonly ExistingCard[],
  target: CardTarget,
  schedulers: Schedulers,
  now: Date,
): Promise<void> {
  const { item, topicIds, active, retention } = target;
  const changes = cardChanges(item.kind, item.level, active, existing);
  const scheduler = await schedulers.get(retention);
  for (const template of changes.create) {
    tx.set(cardRef(store, item.id, template), {
      itemId: item.id,
      template,
      kind: item.kind,
      siblingKey: item.siblingKey,
      topicIds,
      suspended: false,
      retention,
      rotation: 0,
      fsrs: scheduler.newSchedule(cardId(item.id, template), now),
      createdAt: now,
    });
  }
  const suspend = new Set(changes.suspend);
  const resume = new Set(changes.resume);
  for (const card of existing) {
    const suspended = suspend.has(card.template)
      ? true
      : resume.has(card.template)
        ? false
        : card.suspended;
    tx.update(cardRef(store, item.id, card.template), { suspended, topicIds });
  }
}

export interface Approval {
  approved: KindContent;
  level: Level;
  /** The learner's own topics. One deleted since the list on screen was read is left out. */
  topicIds: readonly string[];
  /**
   * Topics by name that may not exist yet, such as the AI's suggestions or a name the learner
   * typed. A name uses the known topic with the same name, ignoring case, or becomes a new
   * topic in the approval's transaction, so a refused approval leaves no empty topic.
   */
  newTopics?: { names: readonly string[]; known: readonly Topic[] } | undefined;
  /** The `draft.revision` the learner saw, so an edit made meanwhile is not approved unseen. */
  revision: number;
}

/**
 * Approves an Inbox item: stores its content, level and topics, creates its new topics, and
 * creates its cards, due at once as new cards, all in one transaction. Throws
 * {@link NotInInboxError} if another device approved, discarded or deleted it first, and
 * {@link DraftChangedError} if its draft was restarted since the learner saw it.
 */
export async function approveItem(
  store: UserStore,
  itemId: string,
  approval: Approval,
  retention: Settings['retention'],
  schedulers: Schedulers,
  now: Date,
): Promise<void> {
  const { kind } = approval.approved;
  const content = v.parse(CONTENT_SCHEMAS[kind], approval.approved.content);
  const topics = chooseTopics(approval.topicIds, approval.newTopics);
  const target = retentionFor(approval.level, retention);
  await changeInInbox(store, itemId, async (tx, ref, item) => {
    if (item.draft.revision !== approval.revision) throw new DraftChangedError();
    const approved: CardOwner = {
      id: item.id,
      kind,
      level: approval.level,
      siblingKey: item.siblingKey,
    };
    const existing = await readCards(tx, store, approved);
    // The last reads, then the writes: a transaction reads everything first.
    const topicIds = await topicIdsFor(tx, store, topics, now);
    const sync = { item: approved, topicIds, active: true, retention: target };
    await syncCards(tx, store, existing, sync, schedulers, now);
    tx.update(ref, {
      status: 'active',
      kind,
      content,
      contentVersion: 1,
      level: approval.level,
      topicIds,
      approvedAt: now,
      updatedAt: now,
    });
  });
}

function cardOwner(item: Item, level: Level | undefined): CardOwner {
  if (item.kind === null || item.level === null) throw new Error('The item is not approved yet.');
  return { id: item.id, kind: item.kind, level: level ?? item.level, siblingKey: item.siblingKey };
}

interface ApprovedChange {
  level?: Level;
  topics?: ChosenTopics;
  active?: boolean;
}

/**
 * Applies a change to a stored approved item and its cards, inside the caller's transaction:
 * a new level, new topics, archiving or restoring.
 */
async function changeApproved(
  tx: Transaction,
  store: UserStore,
  ref: DocumentReference,
  stored: Item,
  change: ApprovedChange,
  context: { retention: Settings['retention']; schedulers: Schedulers; now: Date },
): Promise<void> {
  const { retention, schedulers, now } = context;
  const item = cardOwner(stored, change.level);
  const active = change.active ?? stored.status === 'active';
  const existing = await readCards(tx, store, item);
  // The last reads, then the writes: a transaction reads everything first.
  const topicIds = change.topics
    ? await topicIdsFor(tx, store, change.topics, now)
    : stored.topicIds;
  const target = { item, topicIds, active, retention: retentionFor(item.level, retention) };
  await syncCards(tx, store, existing, target, schedulers, now);
  tx.update(ref, {
    level: item.level,
    topicIds,
    status: active ? 'active' : 'archived',
    updatedAt: now,
  });
}

/**
 * Recognize ↔ Master: adds or suspends the recall card. The new level's memory target applies
 * to each card from its next review.
 */
export async function changeLevel(
  store: UserStore,
  itemId: string,
  level: Level,
  retention: Settings['retention'],
  schedulers: Schedulers,
  now: Date,
): Promise<void> {
  await changeItem(store, itemId, (tx, ref, item) =>
    changeApproved(tx, store, ref, item, { level }, { retention, schedulers, now }),
  );
}

/** Archives an approved item; its cards are suspended and keep their history. */
export async function archiveItem(
  store: UserStore,
  itemId: string,
  retention: Settings['retention'],
  schedulers: Schedulers,
  now: Date,
): Promise<void> {
  await changeItem(store, itemId, (tx, ref, item) =>
    changeApproved(tx, store, ref, item, { active: false }, { retention, schedulers, now }),
  );
}

/**
 * Restores an archived item: an approved one becomes active again, a discarded one returns
 * to the Inbox. Does nothing when the item is no longer archived.
 */
export async function restoreItem(
  store: UserStore,
  itemId: string,
  retention: Settings['retention'],
  schedulers: Schedulers,
  now: Date,
): Promise<void> {
  await changeItem(store, itemId, async (tx, ref, item) => {
    if (item.status !== 'archived') return;
    if (item.approvedAt === null) {
      tx.update(ref, { status: 'inbox', topicIds: item.topicIds, updatedAt: now });
      return;
    }
    await changeApproved(tx, store, ref, item, { active: true }, { retention, schedulers, now });
  });
}

/**
 * Sets an item's topics, without repeats and at most the limit; an approved item's cards get
 * them too. `newTopics` are topics by name, as for {@link Approval}: a new one is created in
 * the same transaction, so a refused change leaves no empty topic.
 */
export async function setTopics(
  store: UserStore,
  itemId: string,
  topicIds: readonly string[],
  retention: Settings['retention'],
  schedulers: Schedulers,
  now: Date,
  newTopics?: Approval['newTopics'],
): Promise<void> {
  const topics = chooseTopics(topicIds, newTopics);
  await changeItem(store, itemId, async (tx, ref, item) => {
    if (item.approvedAt === null) {
      const chosen = await topicIdsFor(tx, store, topics, now);
      tx.update(ref, { topicIds: chosen, updatedAt: now });
      return;
    }
    await changeApproved(tx, store, ref, item, { topics }, { retention, schedulers, now });
  });
}
