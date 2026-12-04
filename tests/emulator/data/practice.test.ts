import { doc, writeBatch } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { cardsAhead, dueCardsStream, NEW_CARDS_LIMIT, newCardsStream } from '~/data/cards';
import { exportData } from '~/data/export';
import { approveItem, captureItem, setTopics } from '~/data/items';
import { recentReviews, recordReview } from '~/data/reviews';
import type { Card } from '~/data/schemas';
import { settingsStream, updateSettings } from '~/data/settings';
import { deleteTopic, ensureTopic, renameTopic, topicsStream } from '~/data/topics';
import type { VocabContent } from '~/domain/content';
import { LIMITS, Rating } from '~/domain/model';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { NOW, card as storedCard, vocabContent } from '../fixtures';
import { nextValue, storedCards, storedItem, useStore } from './store';

const { env, store, schedulers } = useStore();
const retention = DEFAULT_SETTINGS.retention;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const ids = (cards: readonly Card[]) => cards.map((card) => card.id);

async function approvedCard(): Promise<Card> {
  const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
  const approval = {
    approved: { kind: 'vocab' as const, content: vocabContent() as VocabContent },
    level: 'recognize' as const,
    topicIds: [],
  };
  await approveItem(store(), id, approval, retention, schedulers, NOW);
  return (await storedCards(store(), id)).recognize as Card;
}

describe('reviews', () => {
  it('stores the new schedule and the review log entry together', async () => {
    const card = await approvedCard();
    const scheduler = await schedulers.get(card.retention);
    const input = {
      card,
      rating: Rating.Remembered,
      exercise: 'recognize' as const,
      elapsedMs: 7_400.6,
      sessionId: 'session-1',
      device: 'mobile' as const,
    };
    const schedule = await recordReview(store(), input, scheduler, later(1));

    expect((await storedCards(store(), card.itemId)).recognize).toMatchObject({
      rotation: 1,
      fsrs: { reps: 1, dueAt: schedule.dueAt },
    });
    expect(await recentReviews(store())).toMatchObject([
      {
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

  it('follows new cards apart from due ones; a reviewed card leaves the new cards', async () => {
    const card = await approvedCard();
    expect(ids(await nextValue(newCardsStream(store())))).toEqual([card.id]);
    expect(await nextValue(dueCardsStream(store(), later(60)))).toEqual([]);
    const scheduler = await schedulers.get(card.retention);
    const input = {
      card,
      rating: Rating.Remembered,
      exercise: 'recognize' as const,
      elapsedMs: 1,
      sessionId: 's',
      device: 'desktop' as const,
    };
    await recordReview(store(), input, scheduler, NOW);
    expect(await nextValue(newCardsStream(store()))).toEqual([]);
    // Graded Remembered as a new card: due again in 10 minutes.
    expect(await nextValue(dueCardsStream(store(), later(5)))).toEqual([]);
    const due = await nextValue(dueCardsStream(store(), later(10)));
    expect(due.map((entry) => [entry.id, entry.fsrs.reps])).toEqual([[card.id, 1]]);
    expect(ids(await cardsAhead(store(), later(5)))).toEqual([card.id]);
  });

  it('follows only the oldest new cards, and a topic’s own new cards behind them', async () => {
    const itemId = (n: number) => `i${String(n).padStart(2, '0')}`;
    const count = NEW_CARDS_LIMIT + 1;
    await env().withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const batch = writeBatch(db);
      for (let n = 0; n < count; n++) {
        const topicIds = n === count - 1 ? ['t1'] : [];
        const data = { itemId: itemId(n), siblingKey: itemId(n), topicIds, createdAt: later(n) };
        batch.set(doc(db, `users/alice/cards/${itemId(n)}-recognize`), storedCard(data));
      }
      await batch.commit();
    });
    const oldest = Array.from({ length: NEW_CARDS_LIMIT }, (_, n) => `${itemId(n)}-recognize`);
    expect(ids(await nextValue(newCardsStream(store())))).toEqual(oldest);
    expect(ids(await nextValue(newCardsStream(store(), 't1')))).toEqual([
      `${itemId(count - 1)}-recognize`,
    ]);
  });
});

describe('topics', () => {
  it('reuses a topic whatever its case, and keeps names tidy', async () => {
    const first = await ensureTopic(store(), [], '  Large   language models ', NOW);
    const topics = await nextValue(topicsStream(store()), (list) => list.length === 1);
    expect(topics[0]?.name).toBe('Large language models');
    expect(await ensureTopic(store(), topics, 'large language MODELS', NOW)).toBe(first);
    await renameTopic(store(), first, 'LLMs');
    expect(await nextValue(topicsStream(store()), (list) => list[0]?.name === 'LLMs')).toHaveLength(
      1,
    );
  });

  it('refuses a blank topic name with a clear reason', async () => {
    await expect(ensureTopic(store(), [], ' \n ', NOW)).rejects.toThrow('A topic needs a name.');
    const id = await ensureTopic(store(), [], 'LLMs', NOW);
    await expect(renameTopic(store(), id, '  ')).rejects.toThrow('A topic needs a name.');
  });

  it('cuts a long topic name without splitting a character', async () => {
    const name = `${'a'.repeat(LIMITS.topicName - 1)}🙂`;
    await ensureTopic(store(), [], name, NOW);
    const [topic] = await nextValue(topicsStream(store()));
    expect(topic?.name).toBe('a'.repeat(LIMITS.topicName - 1));
  });

  it('deletes a topic from every item and card that has it', async () => {
    const card = await approvedCard();
    const topic = await ensureTopic(store(), [], 'LLMs', NOW);
    await setTopics(store(), card.itemId, [topic, 'other'], retention, schedulers, NOW);
    await deleteTopic(store(), topic);
    expect((await storedItem(store(), card.itemId))?.topicIds).toEqual(['other']);
    expect((await storedCards(store(), card.itemId)).recognize?.topicIds).toEqual(['other']);
    expect(await nextValue(topicsStream(store()), (topics) => topics.length === 0)).toEqual([]);
  });
});

describe('settings and export', () => {
  it('starts from the defaults and changes only what was named', async () => {
    expect(await nextValue(settingsStream(store()))).toEqual(DEFAULT_SETTINGS);
    await updateSettings(store(), { session: { newCards: 5 } }, NOW);
    await updateSettings(store(), { session: { minutes: 20 }, accent: 'uk' }, NOW);
    expect(
      await nextValue(settingsStream(store()), (settings) => settings.accent === 'uk'),
    ).toMatchObject({ session: { minutes: 20, newCards: 5 }, accent: 'uk', theme: 'system' });
  });

  it('keeps a stored group when a change names none of its fields', async () => {
    await updateSettings(store(), { session: { newCards: 5 } }, NOW);
    await updateSettings(store(), { session: {}, theme: 'dark' }, later(1));
    expect(
      await nextValue(settingsStream(store()), (settings) => settings.theme === 'dark'),
    ).toMatchObject({ session: { minutes: 10, newCards: 5 } });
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
