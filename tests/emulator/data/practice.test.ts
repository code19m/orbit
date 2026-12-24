import {
  deleteDoc,
  disableNetwork,
  doc,
  enableNetwork,
  getDocFromServer,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { describe, expect, it, vi } from 'vitest';
import { PartialSaveError } from '~/data/batch';
import {
  cardsAhead,
  dueCardsStream,
  NEW_CARDS_LIMIT,
  newCardsAfter,
  newCardsStream,
} from '~/data/cards';
import { isUnavailable } from '~/data/errors';
import { exportData } from '~/data/export';
import { approveItem, captureItem, readItems, setTopics } from '~/data/items';
import {
  CardUnavailableError,
  newReviewId,
  ReviewedElsewhereError,
  type ReviewInput,
  recordReview,
} from '~/data/reviews';
import type { Card } from '~/data/schemas';
import { settingsStream, updateSettings } from '~/data/settings';
import { userRef } from '~/data/store';
import {
  countTopicItems,
  deleteTopic,
  renameTopic,
  TopicDeletedError,
  topicsStream,
  UnfinishedDeleteError,
} from '~/data/topics';
import type { VocabContent } from '~/domain/content';
import { LIMITS, Rating } from '~/domain/model';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import {
  activeItem,
  inboxItem,
  NOW,
  schedule,
  card as storedCard,
  topic as storedTopic,
  vocabContent,
} from '../fixtures';
import { nextValue, storedCards, storedItem, storedReviews, useStore } from './store';

const { env, store, schedulers } = useStore();
const retention = DEFAULT_SETTINGS.retention;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const ids = (cards: readonly Card[]) => cards.map((card) => card.id);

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

/** A stored field, read from the server. */
const stored = async (path: string, field: string) =>
  (await getDocFromServer(doc(store().db, `users/alice/${path}`))).get(field);

async function approvedCard(): Promise<Card> {
  const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
  const approval = {
    approved: { kind: 'vocab' as const, content: vocabContent() as VocabContent },
    level: 'recognize' as const,
    topicIds: [],
    revision: 0,
  };
  await approveItem(store(), id, approval, retention, schedulers, NOW);
  return (await storedCards(store(), id)).recognize as Card;
}

/** A grade of `card`, as a session sends it. */
function review(card: Card, change: Partial<ReviewInput> = {}): ReviewInput {
  return {
    reviewId: newReviewId(store()),
    card,
    rating: Rating.Remembered,
    exercise: 'recognize',
    elapsedMs: 1,
    sessionId: 's',
    device: 'desktop',
    ...change,
  };
}

describe('reviews', () => {
  it('stores the new schedule and the review log entry together', async () => {
    const card = await approvedCard();
    const scheduler = await schedulers.get(card.retention);
    const input = review(card, { elapsedMs: 7_400.6, sessionId: 'session-1', device: 'mobile' });
    const { rating, schedule } = await recordReview(store(), input, scheduler, later(1));

    expect(rating).toBe(Rating.Remembered);
    expect((await storedCards(store(), card.itemId)).recognize).toMatchObject({
      rotation: 1,
      fsrs: { reps: 1, dueAt: schedule.dueAt },
    });
    expect(await storedReviews(store())).toMatchObject([
      {
        id: input.reviewId,
        cardId: card.id,
        itemId: card.itemId,
        rating: 3,
        exercise: 'recognize',
        reviewedAt: later(1),
        elapsedMs: 7401,
        before: { s: 0, d: 0, r: 0 },
        sessionId: 'session-1',
        device: 'mobile',
      },
    ]);
  });

  it('stores the memory target the grade used, with the schedule it gave', async () => {
    const card = await approvedCard();
    // The learner raised the Recognize target after the card was approved at 85%.
    const scheduler = await schedulers.get(0.9);
    const graded = await recordReview(store(), review(card), scheduler, later(1));

    expect((await storedCards(store(), card.itemId)).recognize).toMatchObject({
      retention: 0.9,
      fsrs: graded.schedule,
    });
  });

  it('writes nothing when the card was reviewed after the session read it', async () => {
    const card = await approvedCard();
    const scheduler = await schedulers.get(card.retention);
    // Another device grades the card first.
    const first = await recordReview(store(), review(card), scheduler, later(1));

    // This session still has the card as it was before that review.
    await expect(
      recordReview(store(), review(card, { rating: Rating.Forgot }), scheduler, later(2)),
    ).rejects.toBeInstanceOf(ReviewedElsewhereError);
    expect((await storedCards(store(), card.itemId)).recognize).toMatchObject({
      rotation: 1,
      fsrs: { reps: 1, dueAt: first.schedule.dueAt, lastReviewAt: later(1) },
    });
    expect(await storedReviews(store())).toHaveLength(1);

    // With the card as stored now, the grade is saved.
    const now = (await storedCards(store(), card.itemId)).recognize as Card;
    await recordReview(store(), review(now, { rating: Rating.Forgot }), scheduler, later(3));
    expect(await storedReviews(store())).toHaveLength(2);
  });

  it('writes nothing when a device whose clock is behind reviewed the card meanwhile', async () => {
    const card = await approvedCard();
    const scheduler = await schedulers.get(card.retention);
    await recordReview(store(), review(card), scheduler, later(10));
    const read = (await storedCards(store(), card.itemId)).recognize as Card;

    // Another device, whose clock is 5 minutes behind, grades the card. Its review counts as
    // made at the last one, so lastReviewAt stays as this session read it.
    await recordReview(store(), review(read), scheduler, later(5));
    expect((await storedCards(store(), card.itemId)).recognize).toMatchObject({
      fsrs: { reps: 2, lastReviewAt: later(10) },
    });

    await expect(
      recordReview(store(), review(read, { rating: Rating.Forgot }), scheduler, later(11)),
    ).rejects.toBeInstanceOf(ReviewedElsewhereError);
    expect(await storedReviews(store())).toHaveLength(2);
  });

  it('stores a grade once when it is saved again after a lost answer', async () => {
    const card = await approvedCard();
    const scheduler = await schedulers.get(card.retention);
    const input = review(card);
    const saved = await recordReview(store(), input, scheduler, later(1));

    // Sent again a minute later with the card as the session had it, the other button and a
    // target changed meanwhile: the stored grade stands, and the session goes on with it.
    const again = { ...input, rating: Rating.Forgot };
    const changed = await schedulers.get(0.9);
    expect(await recordReview(store(), again, changed, later(2))).toEqual({
      rating: Rating.Remembered,
      schedule: saved.schedule,
    });
    expect(await storedReviews(store())).toHaveLength(1);
    expect((await storedCards(store(), card.itemId)).recognize).toMatchObject({
      retention: card.retention,
      rotation: 1,
      fsrs: { reps: 1, lastReviewAt: later(1) },
    });
  });

  it('keeps a stored grade when its card was deleted before the answer came back', async () => {
    const card = await approvedCard();
    const scheduler = await schedulers.get(card.retention);
    const input = review(card);
    await recordReview(store(), input, scheduler, later(1));
    // Another device deleted the item, and its cards, before this one saved again.
    await env().withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), `users/alice/cards/${card.id}`));
    });

    const again = { ...input, rating: Rating.Forgot };
    expect(await recordReview(store(), again, scheduler, later(2))).toMatchObject({
      rating: Rating.Remembered,
    });
    expect(await storedReviews(store())).toHaveLength(1);
  });

  it('writes nothing for a card that is gone or damaged, and says so', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const card = await approvedCard();
    const scheduler = await schedulers.get(card.retention);
    await env().withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `users/alice/cards/${card.id}`), { fsrs: 'damaged' });
    });
    const gone = { ...card, id: 'gone-recognize', itemId: 'gone' };

    for (const unreadable of [card, gone]) {
      await expect(
        recordReview(store(), review(unreadable), scheduler, later(1)),
      ).rejects.toBeInstanceOf(CardUnavailableError);
    }
    expect(await storedReviews(store())).toEqual([]);
    // Damaged data is reported once, by the read; a deleted card is not damaged.
    expect(consoleError).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining(`cards/${card.id}`));
    consoleError.mockRestore();
  });

  it('follows new cards apart from due ones; a reviewed card leaves the new cards', async () => {
    const card = await approvedCard();
    expect(ids(await nextValue(newCardsStream(store())))).toEqual([card.id]);
    expect(await nextValue(dueCardsStream(store(), later(60)))).toEqual([]);
    const scheduler = await schedulers.get(card.retention);
    await recordReview(store(), review(card), scheduler, NOW);
    expect(await nextValue(newCardsStream(store()))).toEqual([]);
    // Graded Remembered as a new card: due again in 10 minutes.
    expect(await nextValue(dueCardsStream(store(), later(5)))).toEqual([]);
    const due = await nextValue(dueCardsStream(store(), later(10)));
    expect(due.map((entry) => [entry.id, entry.fsrs.reps])).toEqual([[card.id, 1]]);
    expect(ids(await cardsAhead(store(), later(5)))).toEqual([card.id]);
  });

  it('reads cards ahead soonest first, for one topic, and as many as asked', async () => {
    const ahead = (itemId: string, minutes: number, change: Record<string, unknown> = {}) =>
      storedCard({
        itemId,
        siblingKey: itemId,
        fsrs: schedule({ state: 2, dueAt: later(minutes) }),
        ...change,
      });
    // Ids sort opposite to the due dates, so the order can only come from dueAt.
    await seed({
      'cards/a-recognize': ahead('a', 30, { topicIds: ['t1'] }),
      'cards/b-recognize': ahead('b', 20),
      'cards/c-recognize': ahead('c', 10, { topicIds: ['t1'] }),
      'cards/d-recognize': ahead('d', 5, { topicIds: ['t1'], suspended: true }),
      'cards/e-recognize': ahead('e', -5, { topicIds: ['t1'] }),
    });
    expect(ids(await cardsAhead(store(), NOW))).toEqual([
      'c-recognize',
      'b-recognize',
      'a-recognize',
    ]);
    expect(ids(await cardsAhead(store(), NOW, { topicId: 't1' }))).toEqual([
      'c-recognize',
      'a-recognize',
    ]);
    expect(ids(await cardsAhead(store(), NOW, { topicId: 't1', max: 1 }))).toEqual(['c-recognize']);
    expect(await cardsAhead(store(), NOW, { topicId: 't2' })).toEqual([]);
  });

  it('reads cards ahead page by page, also when several are due at the same time', async () => {
    const ahead = (itemId: string, minutes: number) =>
      storedCard({
        itemId,
        siblingKey: itemId,
        fsrs: schedule({ state: 2, dueAt: later(minutes) }),
      });
    await seed({
      'cards/d-recognize': ahead('d', 10),
      'cards/a-recognize': ahead('a', 20),
      'cards/b-recognize': ahead('b', 20),
      'cards/c-recognize': ahead('c', 20),
      'cards/e-recognize': ahead('e', 30),
    });

    const pages: string[][] = [];
    let after: Card | undefined;
    do {
      const page = await cardsAhead(store(), NOW, { after, max: 2 });
      after = page.at(-1);
      pages.push(ids(page));
    } while (after !== undefined);
    expect(pages).toEqual([
      ['d-recognize', 'a-recognize'],
      ['b-recognize', 'c-recognize'],
      ['e-recognize'],
      [],
    ]);
  });

  it('reads cards ahead from the server when asked, so offline it fails instead', async () => {
    await seed({
      'cards/a-recognize': storedCard({
        itemId: 'a',
        siblingKey: 'a',
        fsrs: schedule({ state: 2, dueAt: later(30) }),
      }),
    });
    await disableNetwork(store().db);
    try {
      // The cache answers, with what it happens to hold.
      await expect(cardsAhead(store(), NOW)).resolves.toBeInstanceOf(Array);
      const offline = await cardsAhead(store(), NOW, { fromServer: true }).catch(
        (error: unknown) => error,
      );
      expect(offline).toMatchObject({ code: 'unavailable' });
      // Practice tells this expected failure from a real one, and does not report it.
      expect(isUnavailable(offline)).toBe(true);
    } finally {
      await enableNetwork(store().db);
    }
    expect(ids(await cardsAhead(store(), NOW, { fromServer: true }))).toEqual(['a-recognize']);
  });

  it('follows only the oldest new cards, and a topic’s own new cards behind them', async () => {
    const count = NEW_CARDS_LIMIT + 1;
    // Ids sort opposite to the creation times, so the order can only come from createdAt.
    const itemId = (n: number) => `i${String(count - n).padStart(2, '0')}`;
    const docs: Record<string, Record<string, unknown>> = {};
    for (let n = 0; n < count; n++) {
      const topicIds = n === count - 1 ? ['t1'] : [];
      docs[`cards/${itemId(n)}-recognize`] = storedCard({
        itemId: itemId(n),
        siblingKey: itemId(n),
        topicIds,
        createdAt: later(n),
      });
    }
    await seed(docs);
    const oldest = Array.from({ length: NEW_CARDS_LIMIT }, (_, n) => `${itemId(n)}-recognize`);
    expect(ids(await nextValue(newCardsStream(store())))).toEqual(oldest);
    expect(ids(await nextValue(newCardsStream(store(), 't1')))).toEqual([
      `${itemId(count - 1)}-recognize`,
    ]);
  });

  it('reads further pages of new cards in the same order, with a pair approved together', async () => {
    const newCard = (itemId: string, change: Record<string, unknown>) =>
      storedCard({ itemId, siblingKey: itemId, ...change });
    // Ids sort opposite to the creation times; the Master word z has two cards made together.
    await seed({
      'cards/z-recall': newCard('z', { template: 'recall', createdAt: later(0) }),
      'cards/z-recognize': newCard('z', { createdAt: later(0) }),
      'cards/y-recognize': newCard('y', { topicIds: ['t1'], createdAt: later(1) }),
      'cards/x-recognize': newCard('x', { createdAt: later(2) }),
      'cards/w-recognize': newCard('w', { topicIds: ['t1'], createdAt: later(3) }),
      'cards/v-recognize': newCard('v', { suspended: true, createdAt: later(4) }),
      'cards/u-recognize': newCard('u', { fsrs: schedule({ state: 2 }), createdAt: later(5) }),
    });
    const page = await nextValue(newCardsStream(store()));
    expect(ids(page)).toEqual([
      'z-recall',
      'z-recognize',
      'y-recognize',
      'x-recognize',
      'w-recognize',
    ]);
    const [first, second] = page as [Card, Card];
    expect(ids(await newCardsAfter(store(), first, { limit: 2 }))).toEqual([
      'z-recognize',
      'y-recognize',
    ]);
    expect(ids(await newCardsAfter(store(), second, { limit: 10 }))).toEqual([
      'y-recognize',
      'x-recognize',
      'w-recognize',
    ]);
    expect(ids(await newCardsAfter(store(), first, { topicId: 't1', limit: 10 }))).toEqual([
      'y-recognize',
      'w-recognize',
    ]);
  });

  it('follows studied cards that are due, in learning, review or relearning, soonest first', async () => {
    const studied = (itemId: string, state: number, dueAt: Date, change = {}) =>
      storedCard({
        itemId,
        siblingKey: itemId,
        fsrs: schedule({
          state,
          dueAt,
          reps: 1,
          scheduleStatus: state === 2 ? 'review' : 'learning',
        }),
        ...change,
      });
    // Ids sort opposite to the due dates, so the order can only come from fsrs.dueAt.
    await seed({
      'cards/z-recognize': studied('z', 1, later(1)),
      'cards/y-recognize': studied('y', 2, later(2)),
      'cards/x-recognize': studied('x', 3, later(3)),
      'cards/w-recognize': studied('w', 2, later(4), { suspended: true }),
      'cards/v-recognize': studied('v', 2, later(120)),
      'cards/u-recognize': storedCard({ itemId: 'u', siblingKey: 'u' }),
    });
    expect(ids(await nextValue(dueCardsStream(store(), later(60))))).toEqual([
      'z-recognize',
      'y-recognize',
      'x-recognize',
    ]);
  });
});

describe('items for practice', () => {
  it('reads the items of a session from the server, in groups, leaving out missing ones', async () => {
    // More ids than one `in` filter takes, so the read is split into groups.
    const itemIds = Array.from({ length: 32 }, (_, n) => `i${String(n).padStart(2, '0')}`);
    const docs: Record<string, Record<string, unknown>> = {
      // A status no item can have: the parser leaves it out.
      'items/broken': activeItem({ siblingKey: 'broken', status: 'lost' }),
    };
    for (const itemId of itemIds) {
      docs[`items/${itemId}`] = activeItem({ siblingKey: itemId, content: vocabContent() });
    }
    await seed(docs);

    const items = await readItems(store(), [...itemIds, 'missing', 'broken', 'i00']);
    expect(items.map((item) => item.id).sort()).toEqual(itemIds);
    expect(items.find((item) => item.id === 'i31')).toMatchObject({
      kind: 'vocab',
      content: { term: 'regard' },
    });
    expect(await readItems(store(), [])).toEqual([]);
  });
});

describe('topics', () => {
  it('renames a topic with a tidy name', async () => {
    await seed({ 'topics/t': storedTopic() });
    await renameTopic(store(), 't', '  Large   language models ');
    expect(await stored('topics/t', 'name')).toBe('Large language models');
  });

  it('refuses a blank topic name with a clear reason', async () => {
    await seed({ 'topics/t': storedTopic() });
    await expect(renameTopic(store(), 't', ' \n ')).rejects.toThrow('A topic needs a name.');
    expect(await stored('topics/t', 'name')).toBe('LLMs');
  });

  it('cuts a long topic name without splitting a character', async () => {
    await seed({ 'topics/t': storedTopic() });
    await renameTopic(store(), 't', `${'a'.repeat(LIMITS.topicName - 1)}🙂`);
    const [topic] = await nextValue(topicsStream(store()));
    expect(topic?.name).toBe('a'.repeat(LIMITS.topicName - 1));
  });

  it('renames only a topic that still exists, and creates none', async () => {
    await expect(renameTopic(store(), 'gone', 'Travel')).rejects.toBeInstanceOf(TopicDeletedError);
    expect(await stored('topics/gone', 'name')).toBeUndefined();
  });

  it('deletes a topic from every item and card that has it, and says how far it is', async () => {
    const card = await approvedCard();
    await seed({ 'topics/t': storedTopic(), 'topics/other': storedTopic({ name: 'Other' }) });
    await setTopics(store(), card.itemId, ['t', 'other'], retention, schedulers, NOW);
    expect(await countTopicItems(store(), 't')).toBe(1);

    const progress: [number, number][] = [];
    await deleteTopic(store(), 't', (done, total) => progress.push([done, total]));

    expect(progress).toEqual([
      [0, 1],
      [1, 1],
    ]);
    expect((await storedItem(store(), card.itemId))?.topicIds).toEqual(['other']);
    expect((await storedCards(store(), card.itemId)).recognize?.topicIds).toEqual(['other']);
    expect(await countTopicItems(store(), 't')).toBe(0);
    const left = await nextValue(topicsStream(store()), (topics) => topics.length === 1);
    expect(left.map((topic) => topic.id)).toEqual(['other']);
  });

  it('removes the topic from an item that got it while the delete ran', async () => {
    await seed({
      'topics/t': storedTopic(),
      'items/a': activeItem({ siblingKey: 'a', topicIds: ['t'] }),
    });
    // Once the delete has read the tagged items, an item gets the topic, as an approval on
    // another device that read the topic before the delete would give it. One client's writes
    // are stored in order, so this one lands before the delete's own.
    let late: Promise<void> | undefined;
    await deleteTopic(store(), 't', (done) => {
      if (done > 0 || late) return;
      late = setDoc(
        doc(store().db, 'users/alice/items/b'),
        inboxItem({ siblingKey: 'b', topicIds: ['t', 'u'] }),
      );
    });
    await late;

    expect(await stored('items/a', 'topicIds')).toEqual([]);
    expect(await stored('items/b', 'topicIds')).toEqual(['u']);
    expect(await stored('topics/t', 'name')).toBeUndefined();
  });

  it('reads the tagged items from the server, so without a connection it changes nothing', async () => {
    await seed({
      'topics/t': storedTopic(),
      'items/a': activeItem({ siblingKey: 'a', topicIds: ['t'] }),
    });
    await disableNetwork(store().db);
    try {
      await expect(deleteTopic(store(), 't')).rejects.toMatchObject({ code: 'unavailable' });
    } finally {
      await enableNetwork(store().db);
    }
    expect(await stored('items/a', 'topicIds')).toEqual(['t']);
    expect(await stored('topics/t', 'name')).toBe('LLMs');
  });

  it('changes an item and its cards in the same batch, so a failure leaves them in step', async () => {
    // Eight Master words are 24 writes, two batches. A damaged card in the second batch makes
    // the rules refuse that batch.
    const docs: Record<string, Record<string, unknown>> = { 'topics/t': storedTopic() };
    for (let n = 1; n <= 8; n++) {
      const itemId = `i${n}`;
      docs[`items/${itemId}`] = activeItem({
        siblingKey: itemId,
        level: 'master',
        topicIds: ['t'],
      });
      for (const template of ['recall', 'recognize']) {
        const damaged = itemId === 'i8' && template === 'recall' ? { retention: 0.5 } : {};
        docs[`cards/${itemId}-${template}`] = storedCard({
          itemId,
          template,
          siblingKey: itemId,
          topicIds: ['t'],
          ...damaged,
        });
      }
    }
    await seed(docs);

    const progress: [number, number][] = [];
    const deleting = deleteTopic(store(), 't', (done, total) => progress.push([done, total]));
    await expect(deleting).rejects.toBeInstanceOf(UnfinishedDeleteError);
    await expect(deleting).rejects.toHaveProperty('cause', expect.any(PartialSaveError));
    // The first batch holds five whole items (15 writes); the second one is refused.
    expect(progress).toEqual([
      [0, 8],
      [5, 8],
    ]);
    expect(await countTopicItems(store(), 't')).toBe(3);
    for (let n = 1; n <= 8; n++) {
      const item = await stored(`items/i${n}`, 'topicIds');
      const cards = [
        await stored(`cards/i${n}-recall`, 'topicIds'),
        await stored(`cards/i${n}-recognize`, 'topicIds'),
      ];
      expect(cards, `item i${n}`).toEqual([item, item]);
    }
    // The topic stays until every item and card has lost it, so deleting again finishes.
    expect(await stored('topics/t', 'name')).toBe('LLMs');
  });
});

describe('settings and export', () => {
  it('starts from the defaults and changes only what was named', async () => {
    expect(await nextValue(settingsStream(store()))).toEqual(DEFAULT_SETTINGS);
    await updateSettings(store(), { retention: { recognize: 0.9 } }, NOW);
    await updateSettings(store(), { retention: { master: 0.95 }, accent: 'uk' }, NOW);
    expect(
      await nextValue(settingsStream(store()), (settings) => settings.accent === 'uk'),
    ).toMatchObject({
      retention: { recognize: 0.9, master: 0.95 },
      accent: 'uk',
      theme: 'system',
    });
  });

  it('keeps a stored group when a change names none of its fields', async () => {
    await updateSettings(store(), { session: { newCards: 5 } }, NOW);
    await updateSettings(store(), { session: {}, theme: 'dark' }, later(1));
    expect(
      await nextValue(settingsStream(store()), (settings) => settings.theme === 'dark'),
    ).toMatchObject({ session: { newCards: 5 } });
  });

  it('writes nothing for a change that names no field', async () => {
    await updateSettings(store(), { theme: 'dark' }, NOW);
    await updateSettings(store(), { session: {} }, later(1));
    const user = (await getDocFromServer(userRef(store()))).data();
    expect(user?.settings).toEqual({ theme: 'dark' });
    expect(user?.updatedAt.toDate()).toEqual(NOW);
  });

  it('exports everything the learner stored', async () => {
    const card = await approvedCard();
    await updateSettings(store(), { theme: 'dark' }, NOW);
    const data = await exportData(store(), later(1));
    expect(data).toMatchObject({
      app: 'orbit',
      version: 1,
      exportedAt: later(1),
      settings: { theme: 'dark' },
      items: [{ id: card.itemId, createdAt: NOW }],
      cards: [{ id: card.id }],
      reviews: [],
      topics: [],
    });
    expect(JSON.parse(JSON.stringify(data)).items[0].createdAt).toBe(NOW.toISOString());
  });
});
