import { describe, expect, it } from 'vitest';
import { type Action, sendAction } from '~/data/actions';
import { claimDraft } from '~/data/drafts';
import { capturedItem, captureItem, NotInInboxError, newItemId, relatedItems } from '~/data/items';
import { newReviewId, ReviewedElsewhereError } from '~/data/reviews';
import type { Card, Item, Topic } from '~/data/schemas';
import type { VocabContent } from '~/domain/content';
import { Rating } from '~/domain/model';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { NOW, vocabContent } from '../fixtures';
import { storedCards, storedItem, storedReviews, storedTopics, useStore } from './store';

const { store, schedulers } = useStore();
const { retention } = DEFAULT_SETTINGS;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const context = {
  topics: async (): Promise<Topic[]> =>
    (await storedTopics(store())).map((topic) => ({ ...topic, createdAt: NOW })),
  schedulers: async () => {
    await schedulers.ready();
    return schedulers;
  },
};
const send = (action: Action, again = false, at = later(1)) =>
  sendAction(store(), { id: 'entry', at, action }, again, context);
/** Sends an action twice, as after an answer that was lost, and says what is stored each time. */
async function twice<T>(action: Action, read: () => Promise<T>) {
  await send(action);
  const once = await read();
  await send(action, true);
  return [once, await read()] as const;
}

const item = async (id: string) => (await storedItem(store(), id)) as Item;
const captured = () => captureItem(store(), { text: 'regard', source: 'text' }, NOW);
const discard = (itemId: string): Action => ({ kind: 'discard', itemId, title: 'regard' });
const approve = (itemId: string, newTopics: string[] = []): Action => ({
  kind: 'approve',
  itemId,
  title: 'regard',
  approval: {
    approved: { kind: 'vocab', content: vocabContent() as VocabContent },
    level: 'recognize',
    topicIds: [],
    revision: 0,
  },
  newTopics,
  retention,
  related: [],
  siblingKey: itemId,
});

describe('an action that is sent again after its answer was lost', () => {
  it('captures once, and leaves the draft that has started as it is', async () => {
    const itemId = newItemId(store());
    const capture: Action = {
      kind: 'capture',
      itemId,
      capture: { text: ' regard ', source: 'share', context: { source: 'https://ex.com' } },
    };
    await send(capture);
    // What the Inbox shows before the server has it.
    expect(capturedItem(itemId, capture.capture, later(1))).toEqual(await item(itemId));

    await claimDraft(store(), itemId, 'phone', () => NOW);
    await send(capture, true);
    expect((await item(itemId)).draft.state).toBe('generating');
  });

  it('undoes a capture once', async () => {
    const itemId = await captured();
    const [once, again] = await twice({ kind: 'uncapture', itemId }, () =>
      storedItem(store(), itemId),
    );
    expect([once, again]).toEqual([null, null]);
  });

  it('approves once, with one new topic', async () => {
    const itemId = await captured();
    const read = async () => [await item(itemId), await storedCards(store(), itemId)] as const;
    const [once, again] = await twice(approve(itemId, ['Work']), read);
    expect(once[0]).toMatchObject({ status: 'active', approvedAt: later(1) });
    expect(again).toEqual(once);
    expect(await storedTopics(store())).toEqual([{ id: once[0].topicIds[0], name: 'Work' }]);
  });

  it('adds the related words once', async () => {
    const parent = await item(await captured());
    const related = [{ id: newItemId(store()), term: 'regardless' }];
    const [word] = related as [(typeof related)[number]];
    const [once, again] = await twice({ kind: 'related', parent, related }, () => item(word.id));
    expect(once).toMatchObject({ text: 'regardless', parentId: parent.id });
    expect(again).toEqual(once);
    // What the Inbox shows before the server has them.
    expect(relatedItems(parent, related, later(1))).toEqual([once]);
  });

  it('discards and restores once', async () => {
    const itemId = await captured();
    const status = async () => (await item(itemId)).status;
    expect(await twice(discard(itemId), status)).toEqual(['archived', 'archived']);
    expect(await twice({ kind: 'restore', itemId, retention }, status)).toEqual(['inbox', 'inbox']);
  });

  it('grades once, with the schedule the session went on with', async () => {
    const itemId = await captured();
    await send(approve(itemId));
    const card = (await storedCards(store(), itemId)).recognize as Card;
    const scheduler = await schedulers.get(0.9);
    const { schedule } = scheduler.review(card.fsrs, card.id, Rating.Forgot, later(2));
    const grade: Action = {
      kind: 'grade',
      title: 'regard',
      review: {
        reviewId: newReviewId(store()),
        card,
        rating: Rating.Forgot,
        exercise: 'recognize',
        elapsedMs: 5,
        sessionId: 's1',
        device: 'mobile',
      },
      retention: 0.9,
      schedule,
    };
    await send(grade, false, later(2));
    await send(grade, true, later(2));
    expect((await storedCards(store(), itemId)).recognize).toEqual({
      ...card,
      fsrs: schedule,
      retention: 0.9,
      rotation: 1,
    });
    expect(await storedReviews(store())).toHaveLength(1);

    // Another grade made from the same copy of the card, on another device, is refused.
    const other = { ...grade, review: { ...grade.review, reviewId: newReviewId(store()) } };
    await expect(send(other, true, later(3))).rejects.toThrow(ReviewedElsewhereError);
  });
});

describe('an action on an item that another device handled first', () => {
  it('is refused, so that the learner hears about it', async () => {
    const itemId = await captured();
    await send(discard(itemId));
    await expect(send(approve(itemId))).rejects.toThrow(NotInInboxError);
    await expect(send(discard(itemId))).rejects.toThrow(NotInInboxError);
  });
});
