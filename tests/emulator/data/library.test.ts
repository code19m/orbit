import { doc, setDoc, writeBatch } from 'firebase/firestore';
import { describe, expect, it, vi } from 'vitest';
import { itemsCardsStream } from '~/data/cards';
import {
  approveItem,
  archiveItem,
  captureItem,
  discardItem,
  itemStream,
  libraryStream,
  setTopics,
} from '~/data/items';
import { topicRef } from '~/data/store';
import type { VocabContent } from '~/domain/content';
import { LIMITS } from '~/domain/model';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { activeItem, card, NOW, vocabContent } from '../fixtures';
import { nextValue, storedItem, storedTopics, storeTopics, useStore } from './store';

const { env, store, schedulers } = useStore();
const retention = DEFAULT_SETTINGS.retention;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

/** Stores documents under users/alice as earlier valid writes would have, rules off. */
async function seed(docs: Record<string, Record<string, unknown>>) {
  await env().withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const batch = writeBatch(db);
    for (const [path, data] of Object.entries(docs)) {
      batch.set(doc(db, `users/alice/${path}`), data);
    }
    await batch.commit();
  });
}

/** Items `a1`, `a2`… created one minute apart, so the last one is the newest. */
async function seedItems(count: number, change: Record<string, unknown> = {}, prefix = 'a') {
  const docs: Record<string, Record<string, unknown>> = {};
  for (let n = 1; n <= count; n++) {
    docs[`items/${prefix}${n}`] = activeItem({
      siblingKey: `${prefix}${n}`,
      createdAt: later(n),
      ...change,
    });
  }
  await seed(docs);
}

async function approvedItem(text: string, at: Date) {
  const id = await captureItem(store(), { text, source: 'text' }, at);
  const approval = {
    approved: { kind: 'vocab' as const, content: vocabContent() as VocabContent },
    level: 'master' as const,
    topicIds: [],
    revision: 0,
  };
  await approveItem(store(), id, approval, retention, schedulers, at);
  return id;
}

const ids = (items: readonly { id: string }[]) => items.map((item) => item.id);

describe('Library pages', () => {
  it('lists one status newest first, as many as asked, and says whether older ones follow', async () => {
    await seedItems(3);
    await seedItems(1, { status: 'archived' }, 'x');
    await seedItems(
      1,
      { status: 'inbox', kind: null, content: null, level: null, approvedAt: null },
      'i',
    );

    const page = await nextValue(libraryStream(store(), 'active', 2));
    expect(page).toMatchObject({ read: 2, more: true });
    expect(ids(page.items)).toEqual(['a3', 'a2']);

    const whole = await nextValue(libraryStream(store(), 'active', 3));
    expect(ids(whole.items)).toEqual(['a3', 'a2', 'a1']);
    // Exactly as many as asked: nothing older follows.
    expect(whole.more).toBe(false);

    const all = await nextValue(libraryStream(store(), 'active', 'all'));
    expect(all).toMatchObject({ read: 3, more: false });
    expect(ids(all.items)).toEqual(['a3', 'a2', 'a1']);

    const archived = await nextValue(libraryStream(store(), 'archived', 30));
    expect(ids(archived.items)).toEqual(['x1']);
  });

  it('counts a damaged document as read, so a page without it is still full', async () => {
    // Left out, and reported (convert.ts).
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await seedItems(3);
    await seed({ 'items/a2': { ...activeItem({ createdAt: later(2) }), level: 'expert' } });

    const page = await nextValue(libraryStream(store(), 'active', 2));
    expect(page).toMatchObject({ read: 2, more: true });
    expect(ids(page.items)).toEqual(['a3']);
  });

  it('follows changes: an archived item leaves the active page and the next one moves up', async () => {
    const first = await approvedItem('regard', NOW);
    const second = await approvedItem('put off', later(1));
    const values: string[][] = [];
    const stop = libraryStream(
      store(),
      'active',
      1,
    )(
      (page) => values.push(ids(page.items)),
      (error) => {
        throw error;
      },
    );
    try {
      await vi.waitFor(() => expect(values.at(-1)).toEqual([second]));
      await archiveItem(store(), second, retention, schedulers, later(2));
      await vi.waitFor(() => expect(values.at(-1)).toEqual([first]));
    } finally {
      stop();
    }
  });

  it('lists a discarded Inbox item with the archived ones', async () => {
    const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
    await discardItem(store(), id, later(1));
    const archived = await nextValue(libraryStream(store(), 'archived', 30));
    expect(ids(archived.items)).toEqual([id]);
  });
});

describe('one Library item', () => {
  it('waits for the server, then follows the item until it is gone', async () => {
    const id = await approvedItem('regard', NOW);
    expect(await nextValue(itemStream(store(), id))).toMatchObject({ id, status: 'active' });
    expect(await nextValue(itemStream(store(), 'missing'))).toBeNull();
  });
});

describe('cards of several items', () => {
  it('reads the cards of the items named, and only those', async () => {
    await seed({
      'cards/c1': card({ itemId: 'i1', siblingKey: 'i1' }),
      'cards/c2': card({ itemId: 'i2', siblingKey: 'i2', template: 'recall' }),
      'cards/c3': card({ itemId: 'i3', siblingKey: 'i3' }),
    });
    const cards = await nextValue(itemsCardsStream(store(), ['i1', 'i2']));
    expect(cards.map((each) => each.id).sort()).toEqual(['c1', 'c2']);
  });

  it('names 1 to 30 items, as one query allows', () => {
    expect(() => itemsCardsStream(store(), [])).toThrow(RangeError);
    const many = Array.from({ length: 31 }, (_, n) => `i${n}`);
    expect(() => itemsCardsStream(store(), many)).toThrow(RangeError);
    expect(() => itemsCardsStream(store(), many.slice(0, 30))).not.toThrow();
  });
});

describe('topics of a Library item', () => {
  it('creates new topics with the change, and uses a known topic of the same name', async () => {
    const id = await approvedItem('regard', NOW);
    await setDoc(topicRef(store(), 'work'), { name: 'Work', createdAt: NOW });
    const known = [{ id: 'work', name: 'Work', createdAt: NOW }];
    await setTopics(store(), id, [], retention, schedulers, later(1), {
      // "Café" twice: with "e" plus a combining accent, as voice input may bring it, and as "é".
      names: ['Phrasal  verbs', 'WORK', 'Café', 'café'],
      known,
    });

    const topics = await storedTopics(store());
    expect(topics.map((topic) => topic.name)).toEqual(['Café', 'Phrasal verbs', 'Work']);
    const created = (name: string) => topics.find((topic) => topic.name === name)?.id;
    expect((await storedItem(store(), id))?.topicIds).toEqual([
      created('Phrasal verbs'),
      'work',
      created('Café'),
    ]);
  });

  it('treats names that differ only in their apostrophe as one topic', async () => {
    const id = await approvedItem('til', NOW);
    await setDoc(topicRef(store(), 'uz'), { name: 'O‘zbek', createdAt: NOW });
    await setTopics(store(), id, [], retention, schedulers, later(1), {
      names: ["o'zbek", 'Oʻzbek tili', 'O’zbek tili'],
      known: [{ id: 'uz', name: 'O‘zbek', createdAt: NOW }],
    });

    const topics = await storedTopics(store());
    expect(topics).toHaveLength(2);
    // A new name keeps the apostrophe it was typed with.
    const created = topics.find((topic) => topic.name === 'Oʻzbek tili')?.id;
    expect(created).toBeDefined();
    expect((await storedItem(store(), id))?.topicIds).toEqual(['uz', created]);
  });

  it('creates no topic beyond the limit', async () => {
    const id = await approvedItem('regard', NOW);
    const own = Array.from({ length: LIMITS.topicsPerItem }, (_, n) => `t${n}`);
    await storeTopics(store(), own);
    await setTopics(store(), id, own, retention, schedulers, later(1), {
      names: ['One too many'],
      known: [],
    });
    expect(await storedTopics(store())).toHaveLength(own.length);
    expect((await storedItem(store(), id))?.topicIds).toEqual(own);
  });

  it('gives a discarded item new topics too', async () => {
    const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
    await discardItem(store(), id, later(1));
    await setTopics(store(), id, [], retention, schedulers, later(2), {
      names: ['Travel'],
      known: [],
    });
    const [travel] = await storedTopics(store());
    expect((await storedItem(store(), id))?.topicIds).toEqual([travel?.id]);
  });
});
