import {
  deleteDoc,
  disableNetwork,
  doc,
  enableNetwork,
  getDocFromServer,
  updateDoc,
} from 'firebase/firestore';
import { describe, expect, it, vi } from 'vitest';
import {
  type CardsPage,
  cardsAhead,
  dueCardsStream,
  NEW_CARDS_LIMIT,
  newCardsAfter,
  newCardsStream,
} from '~/data/cards';
import { isUnavailable } from '~/data/errors';
import { exportData } from '~/data/export';
import { approveItem, captureItem, readItems } from '~/data/items';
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
import type { VocabContent } from '~/domain/content';
import { Rating } from '~/domain/model';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { activeItem, NOW, schedule, card as storedCard, vocabContent } from '../fixtures';
import { nextValue, storedCards, storedReviews, useStore } from './store';

const { env, store, schedulers, seed } = useStore();
const retention = DEFAULT_SETTINGS.retention;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const ids = (cards: readonly Card[]) => cards.map((card) => card.id);

/** The card ids of a page and of every page behind it. */
async function pages(first: CardsPage): Promise<string[][]> {
  const read: string[][] = [];
  for (let page: CardsPage | undefined = first; page !== undefined; page = await page.next?.()) {
    read.push(ids(page.cards));
  }
  return read;
}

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
    expect(ids((await cardsAhead(store(), later(5))).cards)).toEqual([card.id]);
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
    const read = async (options?: Parameters<typeof cardsAhead>[2]) =>
      ids((await cardsAhead(store(), NOW, options)).cards);
    expect(await read()).toEqual(['c-recognize', 'b-recognize', 'a-recognize']);
    expect(await read({ topicId: 't1' })).toEqual(['c-recognize', 'a-recognize']);
    expect(await read({ topicId: 't1', max: 1 })).toEqual(['c-recognize']);
    expect(await read({ topicId: 't2' })).toEqual([]);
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

    expect(await pages(await cardsAhead(store(), NOW, { max: 2 }))).toEqual([
      ['d-recognize', 'a-recognize'],
      ['b-recognize', 'c-recognize'],
      ['e-recognize'],
    ]);
    // Every page is full: only an empty one shows that no card is left.
    expect(await pages(await cardsAhead(store(), NOW, { max: 5 }))).toEqual([
      ['d-recognize', 'a-recognize', 'b-recognize', 'c-recognize', 'e-recognize'],
      [],
    ]);
  });

  it('finds the cards behind a damaged one', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ahead = (itemId: string, minutes: number, change: Record<string, unknown> = {}) =>
      storedCard({
        itemId,
        siblingKey: itemId,
        fsrs: schedule({ state: 2, dueAt: later(minutes) }),
        ...change,
      });
    await seed({
      'cards/a-recognize': ahead('a', 10),
      'cards/b-recognize': ahead('b', 20, { template: 'spell' }),
      'cards/c-recognize': ahead('c', 30),
    });

    expect(await pages(await cardsAhead(store(), NOW, { max: 2 }))).toEqual([
      ['a-recognize'],
      ['c-recognize'],
    ]);
    // Also when a page holds nothing else, as the one card that Today asks for.
    expect(await pages(await cardsAhead(store(), later(15), { max: 1 }))).toEqual([
      [],
      ['c-recognize'],
      [],
    ]);
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('cards/b-recognize'),
    );
    consoleError.mockRestore();
  });

  it('reads pages from the server, so offline it fails instead of leaving cards out', async () => {
    await seed({
      'cards/a-recognize': storedCard({
        itemId: 'a',
        siblingKey: 'a',
        fsrs: schedule({ state: 2, dueAt: later(30) }),
      }),
      'cards/n-recognize': storedCard({ itemId: 'n', siblingKey: 'n', createdAt: later(0) }),
      'cards/o-recognize': storedCard({ itemId: 'o', siblingKey: 'o', createdAt: later(1) }),
    });
    const [first] = await nextValue(newCardsStream(store()));
    const reads = [() => cardsAhead(store(), NOW), () => newCardsAfter(store(), first as Card)];
    await disableNetwork(store().db);
    try {
      for (const read of reads) {
        const offline = await read().catch((error: unknown) => error);
        expect(offline).toMatchObject({ code: 'unavailable' });
        // Practice tells this expected failure from a real one, and does not report it.
        expect(isUnavailable(offline)).toBe(true);
      }
    } finally {
      await enableNetwork(store().db);
    }
    const online = await Promise.all(reads.map(async (read) => ids((await read()).cards)));
    expect(online).toEqual([['a-recognize'], ['o-recognize']]);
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
    expect(await pages(await newCardsAfter(store(), first, { max: 2 }))).toEqual([
      ['z-recognize', 'y-recognize'],
      ['x-recognize', 'w-recognize'],
      [],
    ]);
    expect(await pages(await newCardsAfter(store(), second))).toEqual([
      ['y-recognize', 'x-recognize', 'w-recognize'],
    ]);
    expect(await pages(await newCardsAfter(store(), first, { topicId: 't1' }))).toEqual([
      ['y-recognize', 'w-recognize'],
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
