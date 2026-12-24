import type { Firestore } from 'firebase/firestore';
import { describe, expect, it, vi } from 'vitest';
import { type Action, sendAction } from '~/data/actions';
import { claimDraft } from '~/data/drafts';
import { RefusedError } from '~/data/errors';
import { archiveItem, capturedItem, NotInInboxError, newItemId, relatedItems } from '~/data/items';
import { newReviewId, ReviewedElsewhereError } from '~/data/reviews';
import type { Card, Item } from '~/data/schemas';
import type { VocabContent } from '~/domain/content';
import { Rating } from '~/domain/model';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { NOW, vocabContent } from '../fixtures';
import { captureNew, storedCards, storedItem, storedReviews, useStore } from './store';

const { env, store, schedulers } = useStore();
const { retention } = DEFAULT_SETTINGS;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const loaded = async () => {
  await schedulers.ready();
  return schedulers;
};
const send = (action: Action, at = later(1), to = store()) =>
  sendAction(to, { id: 'entry', at, action }, loaded);
/** Sends an action twice, as after an answer that was lost, and says what is stored each time. */
async function twice<T>(action: Action, read: () => Promise<T>) {
  await send(action);
  const once = await read();
  await send(action);
  return [once, await read()] as const;
}

const item = async (id: string) => (await storedItem(store(), id)) as Item;
const captured = () => captureNew(store(), { text: 'regard', source: 'text' }, NOW);
const discard = (itemId: string): Action => ({ kind: 'discard', itemId, title: 'regard' });
const approve = (itemId: string): Action => ({
  kind: 'approve',
  itemId,
  title: 'regard',
  approval: {
    approved: { kind: 'vocab', content: vocabContent() as VocabContent },
    level: 'recognize',
    topicIds: [],
    revision: 0,
  },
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
    expect(await send(capture)).toEqual([]);
    // What the Inbox shows before the server has it.
    expect(capturedItem(itemId, capture.capture, later(1))).toEqual(await item(itemId));

    await claimDraft(store(), itemId, 'phone', () => NOW);
    expect(await send(capture)).toEqual([]);
    expect((await item(itemId)).draft.state).toBe('generating');

    // Handled on another device since: it must not come back.
    await send(discard(itemId));
    expect(await send(capture)).toEqual([itemId]);
    expect((await item(itemId)).status).toBe('archived');
  });

  it('undoes a capture once', async () => {
    const itemId = await captured();
    const [once, again] = await twice({ kind: 'uncapture', itemId }, () =>
      storedItem(store(), itemId),
    );
    expect([once, again]).toEqual([null, null]);
  });

  it('approves once, whatever happened to the item since', async () => {
    const itemId = await captured();
    const read = async () => [await item(itemId), await storedCards(store(), itemId)] as const;
    const [once, again] = await twice(approve(itemId), read);
    expect(once[0]).toMatchObject({ status: 'active', approvedAt: later(1) });
    expect(again).toEqual(once);

    await archiveItem(store(), itemId, retention, schedulers, later(2));
    await send(approve(itemId));
    expect((await item(itemId)).status).toBe('archived');
  });

  it('adds the related words once', async () => {
    const parent = await item(await captured());
    const related = ['regardless', 'disregard'].map((term) => ({ id: newItemId(store()), term }));
    const words: Action = { kind: 'related', parent, related };
    const read = () => Promise.all(related.map(({ id }) => item(id)));
    const [once, again] = await twice(words, read);
    expect(once).toMatchObject([
      { text: 'regardless', parentId: parent.id },
      { text: 'disregard', parentId: parent.id },
    ]);
    expect(again).toEqual(once);
    // What the Inbox shows before the server has them.
    expect(relatedItems(parent, related, later(1))).toEqual(once);

    const [first] = related.map(({ id }) => id);
    await send(discard(first as string));
    expect(await send(words)).toEqual([first]);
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
    await send(grade, later(2));
    await send(grade, later(2));
    expect((await storedCards(store(), itemId)).recognize).toEqual({
      ...card,
      fsrs: schedule,
      retention: 0.9,
      rotation: 1,
    });
    expect(await storedReviews(store())).toHaveLength(1);

    // Another grade made from the same copy of the card, on another device, is refused.
    const other = { ...grade, review: { ...grade.review, reviewId: newReviewId(store()) } };
    await expect(send(other, later(3))).rejects.toThrow(ReviewedElsewhereError);
  });
});

describe('an action on an item that another device handled first', () => {
  it('is refused, so that the learner hears about it', async () => {
    const itemId = await captured();
    await send(approve(itemId), later(2));
    // The same approval but for its moment, as another device makes it.
    for (const action of [approve(itemId), discard(itemId), { kind: 'uncapture', itemId } as const])
      await expect(send(action)).rejects.toThrow(NotInInboxError);
    expect((await item(itemId)).approvedAt).toEqual(later(2));
  });

  it('is refused after a discard too, unless it discards the item itself', async () => {
    const itemId = await captured();
    await send(discard(itemId));
    await expect(send(approve(itemId))).rejects.toThrow(NotInInboxError);
    await send(discard(itemId), later(5));
    expect((await item(itemId)).updatedAt).toEqual(later(1));
  });
});

describe('an action the rules refuse', () => {
  /** Words that belong to a group the rules do not accept: its name is too long. */
  const refused = (): Action => ({
    kind: 'related',
    parent: { id: 'x', siblingKey: 'x'.repeat(1501) },
    related: [{ id: newItemId(store()), term: 'regardless' }],
  });

  it('can never be saved, when they let the account in', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(send(refused())).rejects.toThrow(RefusedError);
    consoleError.mockRestore();
  });

  it('can be saved later, when they do not let the account in now', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = env().authenticatedContext('bob').firestore() as unknown as Firestore;
    const failure = send(refused(), later(1), { db, uid: 'bob' });
    await expect(failure).rejects.toMatchObject({ code: 'permission-denied' });
    consoleError.mockRestore();
  });
});

it('can never be saved when Firestore cannot store it', async () => {
  const itemId = await captured();
  const damaged = approve(itemId) as Extract<Action, { kind: 'approve' }>;
  const approval = { ...damaged.approval, approved: { kind: 'vocab', content: {} } };
  await expect(send({ ...damaged, approval } as Action)).rejects.toThrow(RefusedError);
  expect((await item(itemId)).status).toBe('inbox');
});
