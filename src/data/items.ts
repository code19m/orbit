import {
  type DocumentReference,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  type Transaction,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import * as v from 'valibot';
import { cardChanges, retentionFor, templatesFor } from '~/domain/cards';
import { CONTENT_SCHEMAS } from '~/domain/content';
import { NEW_DRAFT, restart } from '~/domain/draft';
import { type CaptureSource, type ItemKind, type Level, LIMITS } from '~/domain/model';
import type { Schedulers } from '~/domain/scheduler';
import type { Settings } from '~/domain/settings';
import { readDoc } from './convert';
import { queryStream, type Source } from './live';
import { type Card, type Item, type KindContent, parseCard, parseItem } from './schemas';
import { cardId, cardRef, itemRef, itemsRef, type UserStore } from './store';

/**
 * Items and the cards that follow them (architecture.md §3). Every change that touches an item
 * and its cards is one transaction, so an item and its cards never disagree.
 */

/** Items in one status, newest first. The Inbox is `inbox`; the Library shows the others. */
export function itemsStream(store: UserStore, status: Item['status']): Source<Item[]> {
  return queryStream(
    query(itemsRef(store), where('status', '==', status), orderBy('createdAt', 'desc')),
    parseItem,
  );
}

/** One item; null when it does not exist or was deleted. */
export function itemStream(store: UserStore, itemId: string): Source<Item | null> {
  return (next, error) =>
    onSnapshot(itemRef(store, itemId), (snapshot) => next(readDoc(snapshot, parseItem)), error);
}

export interface Capture {
  text: string;
  source: CaptureSource;
  context?: { sentence?: string; source?: string } | undefined;
}

function newItem(
  capture: Capture,
  ids: { id: string; parentId: string | null; siblingKey?: string },
  now: Date,
) {
  return {
    kind: null,
    lang: 'en',
    text: capture.text,
    source: capture.source,
    context: capture.context ?? {},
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

/** Saves a capture to the Inbox; the draft worker picks it up. Returns the new item's id. */
export async function captureItem(store: UserStore, capture: Capture, now: Date): Promise<string> {
  const ref = doc(itemsRef(store));
  const batch = writeBatch(store.db);
  batch.set(ref, newItem(capture, { id: ref.id, parentId: null }, now));
  await batch.commit();
  return ref.id;
}

/** "Paste many": one item per text, all saved together or not at all. */
export async function captureMany(
  store: UserStore,
  texts: readonly string[],
  now: Date,
): Promise<string[]> {
  const batch = writeBatch(store.db);
  const ids = texts.map((text) => {
    const ref = doc(itemsRef(store));
    batch.set(ref, newItem({ text, source: 'text' }, { id: ref.id, parentId: null }, now));
    return ref.id;
  });
  await batch.commit();
  return ids;
}

/**
 * "Learn this too": captures related terms as their own items. They are siblings of the
 * parent, so a session never shows a word next to the word it came from.
 */
export async function captureRelated(
  store: UserStore,
  parent: Pick<Item, 'id' | 'siblingKey'>,
  terms: readonly string[],
  now: Date,
): Promise<string[]> {
  const batch = writeBatch(store.db);
  const ids = terms.map((text) => {
    const ref = doc(itemsRef(store));
    const ids = { id: ref.id, parentId: parent.id, siblingKey: parent.siblingKey };
    batch.set(ref, newItem({ text, source: 'text' }, ids, now));
    return ref.id;
  });
  await batch.commit();
  return ids;
}

/** Undo of a capture: deletes an Inbox item. Rules allow deleting Inbox items only. */
export function removeItem(store: UserStore, itemId: string): Promise<void> {
  return deleteDoc(itemRef(store, itemId));
}

/** Changes what was captured, and drafts it again. */
export function editCapture(
  store: UserStore,
  item: Item,
  capture: Pick<Capture, 'text' | 'context'>,
  now: Date,
): Promise<void> {
  return updateDoc(itemRef(store, item.id), {
    text: capture.text.slice(0, LIMITS.itemText),
    context: capture.context ?? {},
    draft: restart(item.draft),
    updatedAt: now,
  });
}

/** Sets the kind before approval (the AI guessed wrong), and drafts it again. */
export function setKind(store: UserStore, item: Item, kind: ItemKind, now: Date): Promise<void> {
  return updateDoc(itemRef(store, item.id), { kind, draft: restart(item.draft), updatedAt: now });
}

/** Asks for a new draft: Retry after a failure, or Draft again. */
export function redraft(store: UserStore, item: Item, now: Date): Promise<void> {
  return updateDoc(itemRef(store, item.id), { draft: restart(item.draft), updatedAt: now });
}

/** Moves an Inbox item out of the way without approving it. It can be restored. */
export function discardItem(store: UserStore, itemId: string, now: Date): Promise<void> {
  return updateDoc(itemRef(store, itemId), { status: 'archived', updatedAt: now });
}

/** Replaces approved content after an edit or a refinement. */
export function updateContent(
  store: UserStore,
  itemId: string,
  approved: KindContent,
  now: Date,
): Promise<void> {
  const content = v.parse(CONTENT_SCHEMAS[approved.kind], approved.content);
  return updateDoc(itemRef(store, itemId), { content, updatedAt: now });
}

/** What card sync needs to know about an approved item. */
interface CardOwner {
  id: string;
  kind: ItemKind;
  level: Level;
  siblingKey: string;
}

/** Every card an item of this kind can have, read inside a transaction. */
async function readCards(tx: Transaction, store: UserStore, item: CardOwner) {
  const templates = templatesFor(item.kind, 'master');
  const snapshots = await Promise.all(
    templates.map((template) => tx.get(cardRef(store, item.id, template))),
  );
  return snapshots.flatMap((snapshot) => {
    const card = readDoc(snapshot, parseCard);
    return card ? [card] : [];
  });
}

interface CardTarget {
  item: CardOwner;
  topicIds: readonly string[];
  active: boolean;
  retention: number;
}

/**
 * Brings an item's cards in line with its kind, level and status: creates the missing ones,
 * suspends the ones it no longer needs, resumes the ones it needs again, and copies the
 * topics and memory target to all of them.
 */
async function syncCards(
  tx: Transaction,
  store: UserStore,
  existing: readonly Card[],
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
    tx.update(cardRef(store, item.id, card.template), { suspended, topicIds, retention });
  }
}

export interface Approval {
  approved: KindContent;
  level: Level;
  topicIds: readonly string[];
}

const NOT_IN_INBOX = 'The item is no longer in the Inbox.';

/** Reads an item inside a transaction; fails when it was deleted meanwhile. */
async function readItem(tx: Transaction, ref: DocumentReference): Promise<Item> {
  const item = readDoc(await tx.get(ref), parseItem);
  if (!item) throw new Error('The item no longer exists.');
  return item;
}

/**
 * Approves an Inbox item: stores its content, level and topics, and creates its cards, due at
 * once as new cards. Fails if another device approved or discarded it first.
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
  const target = retentionFor(approval.level, retention);
  await runTransaction(store.db, async (tx) => {
    const ref = itemRef(store, itemId);
    const item = await readItem(tx, ref);
    if (item.status !== 'inbox') throw new Error(NOT_IN_INBOX);
    const approved: CardOwner = {
      id: item.id,
      kind,
      level: approval.level,
      siblingKey: item.siblingKey,
    };
    const existing = await readCards(tx, store, approved);
    const sync = { item: approved, topicIds: approval.topicIds, active: true, retention: target };
    await syncCards(tx, store, existing, sync, schedulers, now);
    tx.update(ref, {
      status: 'active',
      kind,
      content,
      contentVersion: 1,
      level: approval.level,
      topicIds: approval.topicIds,
      approvedAt: now,
      updatedAt: now,
    });
  });
}

function cardOwner(item: Item, level: Level | undefined): CardOwner {
  if (item.kind === null || item.level === null) throw new Error('The item is not approved yet.');
  return { id: item.id, kind: item.kind, level: level ?? item.level, siblingKey: item.siblingKey };
}

/**
 * Applies a change to an approved item and its cards in one transaction: a new level, new
 * topics, archiving or restoring.
 */
async function changeApproved(
  store: UserStore,
  itemId: string,
  change: { level?: Level; topicIds?: readonly string[]; active?: boolean },
  retention: Settings['retention'],
  schedulers: Schedulers,
  now: Date,
): Promise<void> {
  await runTransaction(store.db, async (tx) => {
    const ref = itemRef(store, itemId);
    const current = await readItem(tx, ref);
    const item = cardOwner(current, change.level);
    const active = change.active ?? current.status === 'active';
    const topicIds = change.topicIds ?? current.topicIds;
    const existing = await readCards(tx, store, item);
    const target = retentionFor(item.level, retention);
    await syncCards(
      tx,
      store,
      existing,
      { item, topicIds, active, retention: target },
      schedulers,
      now,
    );
    tx.update(ref, {
      level: item.level,
      topicIds,
      status: active ? 'active' : 'archived',
      updatedAt: now,
    });
  });
}

/** Recognize ↔ Master: adds or suspends the recall card and changes the memory target. */
export function changeLevel(
  store: UserStore,
  itemId: string,
  level: Level,
  retention: Settings['retention'],
  schedulers: Schedulers,
  now: Date,
): Promise<void> {
  return changeApproved(store, itemId, { level }, retention, schedulers, now);
}

/** Archives an approved item; its cards are suspended and keep their history. */
export function archiveItem(
  store: UserStore,
  itemId: string,
  retention: Settings['retention'],
  schedulers: Schedulers,
  now: Date,
): Promise<void> {
  return changeApproved(store, itemId, { active: false }, retention, schedulers, now);
}

/** Restores an archived item: an approved one becomes active again, a discarded one returns to the Inbox. */
export async function restoreItem(
  store: UserStore,
  item: Item,
  retention: Settings['retention'],
  schedulers: Schedulers,
  now: Date,
): Promise<void> {
  if (item.approvedAt === null) {
    await updateDoc(itemRef(store, item.id), { status: 'inbox', updatedAt: now });
    return;
  }
  await changeApproved(store, item.id, { active: true }, retention, schedulers, now);
}

/** Sets an item's topics; an approved item's cards get them too. */
export async function setTopics(
  store: UserStore,
  item: Item,
  topicIds: readonly string[],
  retention: Settings['retention'],
  schedulers: Schedulers,
  now: Date,
): Promise<void> {
  const ids = [...new Set(topicIds)].slice(0, LIMITS.topicsPerItem);
  if (item.approvedAt === null) {
    await updateDoc(itemRef(store, item.id), { topicIds: ids, updatedAt: now });
    return;
  }
  await changeApproved(store, item.id, { topicIds: ids }, retention, schedulers, now);
}
