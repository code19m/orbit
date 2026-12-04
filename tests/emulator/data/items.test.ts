import { doc, getDoc, setDoc } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { dueCardsStream } from '~/data/cards';
import {
  approveItem,
  archiveItem,
  captureItem,
  captureMany,
  captureRelated,
  changeLevel,
  discardItem,
  itemStream,
  itemsStream,
  removeItem,
  restoreItem,
  setTopics,
} from '~/data/items';
import type { Item } from '~/data/schemas';
import type { VocabContent } from '~/domain/content';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { activeItem, NOW, vocabContent } from '../fixtures';
import { nextValue, storedCards, storedItem, useStore } from './store';

const { env, store, schedulers } = useStore();
const retention = DEFAULT_SETTINGS.retention;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const approved = (level: 'recognize' | 'master' = 'master', topicIds: string[] = []) => ({
  approved: { kind: 'vocab' as const, content: vocabContent() as VocabContent },
  level,
  topicIds,
});

async function capturedAndApproved(level: 'recognize' | 'master' = 'master') {
  const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
  await approveItem(store(), id, approved(level), retention, schedulers, NOW);
  return id;
}

const item = async (id: string) => (await storedItem(store(), id)) as Item;
const cardsOf = (id: string) => storedCards(store(), id);

describe('capture', () => {
  it('saves a capture to the Inbox as its own sibling group, newest first', async () => {
    const first = await captureItem(store(), { text: 'regardless', source: 'text' }, NOW);
    const second = await captureItem(
      store(),
      { text: 'put off', source: 'share', context: { source: 'https://ex.com' } },
      later(1),
    );
    const inbox = await nextValue(itemsStream(store(), 'inbox'), (items) => items.length === 2);
    expect(inbox.map((entry) => entry.id)).toEqual([second, first]);
    expect(inbox[1]).toMatchObject({
      kind: null,
      content: null,
      siblingKey: first,
      draft: { state: 'pending', attempts: 0 },
      createdAt: NOW,
    });
    expect(inbox[0]?.context).toEqual({ source: 'https://ex.com' });
  });

  it('saves the most lines Paste many allows in one write', async () => {
    const texts = Array.from({ length: 200 }, (_, i) => `word ${i}`);
    const ids = await captureMany(store(), texts, NOW);
    const inbox = await nextValue(itemsStream(store(), 'inbox'), (items) => items.length === 200);
    expect(new Set(inbox.map((entry) => entry.id))).toEqual(new Set(ids));
  });

  it('puts related terms in the parent’s sibling group', async () => {
    const parent = await capturedAndApproved();
    const [child] = await captureRelated(
      store(),
      { id: parent, siblingKey: parent },
      ['regardless'],
      NOW,
    );
    expect(await nextValue(itemStream(store(), child as string))).toMatchObject({
      parentId: parent,
      siblingKey: parent,
    });
  });

  it('undoes a capture, but never deletes an approved item', async () => {
    const inbox = await captureItem(store(), { text: 'x', source: 'text' }, NOW);
    await removeItem(store(), inbox);
    expect(await storedItem(store(), inbox)).toBeNull();
    const kept = await capturedAndApproved();
    await expect(removeItem(store(), kept)).rejects.toThrow();
  });
});

describe('approval and level', () => {
  it('creates the cards for the level, due at once, with the memory target', async () => {
    const id = await capturedAndApproved('master');
    const cards = await cardsOf(id);
    expect(Object.keys(cards).sort()).toEqual(['recall', 'recognize']);
    expect(cards.recall).toMatchObject({
      id: `${id}-recall`,
      kind: 'vocab',
      siblingKey: id,
      suspended: false,
      retention: retention.master,
      rotation: 0,
      createdAt: NOW,
      fsrs: { dueAt: NOW, state: 0 },
    });
    expect(await item(id)).toMatchObject({
      status: 'active',
      level: 'master',
      approvedAt: NOW,
      content: { term: 'regard' },
    });
  });

  it('approves only once, so a second device cannot reset the cards', async () => {
    const id = await capturedAndApproved();
    await expect(
      approveItem(store(), id, approved(), retention, schedulers, later(5)),
    ).rejects.toThrow('no longer in the Inbox');
  });

  it('suspends the recall card at Recognize and resumes it with its history at Master', async () => {
    const id = await capturedAndApproved('master');
    const before = (await cardsOf(id)).recall;
    await changeLevel(store(), id, 'recognize', retention, schedulers, later(1));
    let cards = await cardsOf(id);
    expect(cards.recall?.suspended).toBe(true);
    expect(cards.recognize).toMatchObject({ suspended: false, retention: retention.recognize });

    await changeLevel(store(), id, 'master', retention, schedulers, later(2));
    cards = await cardsOf(id);
    expect(cards.recall).toMatchObject({ suspended: false, retention: retention.master });
    expect(cards.recall?.fsrs).toEqual(before?.fsrs);
    expect((await item(id)).level).toBe('master');
  });

  it('copies topics to the cards', async () => {
    const id = await capturedAndApproved('master');
    await setTopics(store(), await item(id), ['t1', 't1', 't2'], retention, schedulers, NOW);
    const cards = await cardsOf(id);
    expect(cards.recognize?.topicIds).toEqual(['t1', 't2']);
    expect(cards.recall?.topicIds).toEqual(['t1', 't2']);
  });
});

describe('archive and restore', () => {
  it('suspends every card while archived, and leaves no due cards', async () => {
    const id = await capturedAndApproved('master');
    await archiveItem(store(), id, retention, schedulers, later(1));
    expect(Object.values(await cardsOf(id)).map((card) => card.suspended)).toEqual([true, true]);
    // Waits for the server's answer; a wrong query never yields an empty list and times out.
    expect(await nextValue(dueCardsStream(store(), later(60)), (due) => due.length === 0)).toEqual(
      [],
    );

    await restoreItem(store(), await item(id), retention, schedulers, later(2));
    expect(Object.values(await cardsOf(id)).map((card) => card.suspended)).toEqual([false, false]);
    expect((await item(id)).status).toBe('active');
  });

  it('returns a discarded Inbox item to the Inbox', async () => {
    const id = await captureItem(store(), { text: 'x', source: 'text' }, NOW);
    await discardItem(store(), id, NOW);
    expect((await item(id)).status).toBe('archived');
    await restoreItem(store(), await item(id), retention, schedulers, NOW);
    expect((await item(id)).status).toBe('inbox');
  });
});

describe('reading stored items', () => {
  it('shows an item whose content no longer matches its schema, without content', async () => {
    const path = `users/alice/items/old`;
    await env().withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), path), activeItem({ content: { term: '' } }));
    });
    expect(await item('old')).toMatchObject({ status: 'active', kind: 'vocab', content: null });
  });

  it('reads stored timestamps as dates', async () => {
    const id = await captureItem(store(), { text: 'x', source: 'text' }, NOW);
    const raw = await getDoc(doc(store().db, `users/alice/items/${id}`));
    expect(raw.data()?.createdAt).not.toBeInstanceOf(Date);
    expect((await item(id)).createdAt).toEqual(NOW);
  });
});
