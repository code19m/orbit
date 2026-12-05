import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteDoc, doc, type Firestore, setDoc, updateDoc } from 'firebase/firestore';
import { beforeEach, describe, it } from 'vitest';
import { allowlist, useRulesEnv } from '../env';
import {
  activeItem,
  card,
  draft,
  inboxItem,
  NOW,
  review,
  schedule,
  topic,
  user,
} from '../fixtures';

const env = useRulesEnv();
let db: Firestore;

/** Writes a document with the rules turned off, as an earlier valid write would have. */
async function seed(env: RulesTestEnvironment, path: string, data: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), path), data);
  });
}

beforeEach(async () => {
  await allowlist(env(), 'alice');
  db = env().authenticatedContext('alice').firestore() as unknown as Firestore;
});

const write = (path: string, data: Record<string, unknown>) => setDoc(doc(db, path), data);

describe('items', () => {
  const path = 'users/alice/items/i1';

  it('accepts a new Inbox item, and text of 2,000 characters in any script', async () => {
    await assertSucceeds(write(path, inboxItem()));
    await assertSucceeds(write('users/alice/items/i2', inboxItem({ text: 'ж'.repeat(2000) })));
  });

  it('accepts a new Inbox item with the kind the learner chose at capture', async () => {
    await assertSucceeds(write(path, inboxItem({ kind: 'question' })));
  });

  it.each([
    ['an approved item', activeItem()],
    ['an Inbox item with an approval time', inboxItem({ approvedAt: NOW })],
    ['an unknown field', { ...inboxItem(), extra: true }],
    ['a missing field', (({ lang: _, ...rest }) => rest)(inboxItem())],
    ['empty text', inboxItem({ text: '' })],
    ['text over 2,000 characters', inboxItem({ text: 'a'.repeat(2001) })],
    ['an unknown kind', inboxItem({ kind: 'idiom' })],
    ['an unknown source', inboxItem({ source: 'email' })],
    ['an unknown context field', inboxItem({ context: { page: 3 } })],
    [
      'a context sentence over 1,000 characters',
      inboxItem({ context: { sentence: 'a'.repeat(1001) } }),
    ],
    ['more than 10 topics', inboxItem({ topicIds: Array(11).fill('t') })],
    ['an empty topic id', inboxItem({ topicIds: ['t1', ''] })],
    ['an unknown draft state', inboxItem({ draft: draft({ state: 'queued' }) })],
    ['more than 3 attempts', inboxItem({ draft: draft({ attempts: 4 }) })],
    ['a negative draft revision', inboxItem({ draft: draft({ revision: -1 }) })],
    ['a draft revision that is not a whole number', inboxItem({ draft: draft({ revision: 1.5 }) })],
    [
      'a draft without a revision',
      inboxItem({ draft: (({ revision: _, ...rest }) => rest)(draft()) }),
    ],
    [
      'a draft error over 500 characters',
      inboxItem({ draft: draft({ state: 'failed', error: 'e'.repeat(501) }) }),
    ],
    ['a claim id over 64 characters', inboxItem({ draft: draft({ claimId: 'c'.repeat(65) }) })],
    ['a draft with an unknown field', inboxItem({ draft: { ...draft(), worker: 'x' } })],
    ['a creation time that is not a timestamp', inboxItem({ createdAt: '2026-12-05' })],
  ])('refuses to create %s', async (_, data) => {
    await assertFails(write(path, data));
  });

  it('accepts approval, but not an active item without content, level or approval time', async () => {
    await seed(env(), path, inboxItem());
    await assertFails(updateDoc(doc(db, path), { status: 'active', kind: 'vocab' }));
    await assertFails(write(path, activeItem({ approvedAt: null })));
    await assertSucceeds(write(path, activeItem()));
  });

  it.each([
    ['clear its approval time', { approvedAt: null }],
    ['return to the Inbox', { status: 'inbox' }],
    ['change its kind', { kind: 'grammar' }],
  ])('refuses to let an approved item %s', async (_, change) => {
    await seed(env(), path, activeItem({ status: 'archived' }));
    await assertFails(updateDoc(doc(db, path), change));
  });

  it.each(['active', 'archived'])(
    'accepts new content for an %s approved item, but never takes it away',
    async (status) => {
      await seed(env(), path, activeItem({ status }));
      await assertSucceeds(
        updateDoc(doc(db, path), { content: { term: 'regards' }, updatedAt: new Date() }),
      );
      // Null on an archived item is the one write only this rule refuses: the general check
      // lets null through, and an active item needs content anyway. Other values that are not
      // a map fail the general check too.
      await assertFails(updateDoc(doc(db, path), { content: null }));
      await assertFails(updateDoc(doc(db, path), { content: 'regards' }));
    },
  );

  it('keeps the creation time, sibling group and parent', async () => {
    await seed(env(), path, inboxItem());
    await assertFails(updateDoc(doc(db, path), { createdAt: new Date() }));
    await assertFails(updateDoc(doc(db, path), { siblingKey: 'other' }));
    await assertFails(updateDoc(doc(db, path), { parentId: 'other' }));
    await assertSucceeds(
      updateDoc(doc(db, path), { text: 'regardless of', updatedAt: new Date() }),
    );
  });

  it('deletes only Inbox items that were never approved', async () => {
    await seed(env(), path, inboxItem());
    await seed(env(), 'users/alice/items/i2', activeItem());
    await seed(env(), 'users/alice/items/i3', inboxItem({ approvedAt: NOW }));
    await assertSucceeds(deleteDoc(doc(db, path)));
    await assertFails(deleteDoc(doc(db, 'users/alice/items/i2')));
    await assertFails(deleteDoc(doc(db, 'users/alice/items/i3')));
  });
});

describe('cards', () => {
  const path = 'users/alice/cards/i1-recognize';

  it('accepts a card whose id names its item and template', async () => {
    await assertSucceeds(write(path, card()));
  });

  it.each([
    ['an id that does not match', 'users/alice/cards/other', card()],
    ['a memory target outside 0.7–0.97', path, card({ retention: 0.99 })],
    ['an unknown template', 'users/alice/cards/i1-write', card({ template: 'write' })],
    [
      'a schedule with a missing field',
      path,
      card({ fsrs: (({ reps: _, ...rest }) => rest)(schedule()) }),
    ],
    ['an unknown FSRS state', path, card({ fsrs: schedule({ state: 4 }) })],
    ['a negative rotation', path, card({ rotation: -1 })],
    ['more than 10 topics', path, card({ topicIds: Array(11).fill('t') })],
  ])('refuses %s', async (_, at, data) => {
    await assertFails(write(at, data));
  });

  it('is never deleted, and keeps its kind and creation time', async () => {
    await seed(env(), path, card());
    await assertFails(deleteDoc(doc(db, path)));
    await assertFails(updateDoc(doc(db, path), { kind: 'grammar' }));
    await assertFails(updateDoc(doc(db, path), { createdAt: new Date() }));
    await assertSucceeds(updateDoc(doc(db, path), { suspended: true }));
  });
});

describe('reviews', () => {
  const path = 'users/alice/reviews/r1';

  it('appends a review and never changes or deletes one', async () => {
    await assertSucceeds(write(path, review()));
    await assertFails(updateDoc(doc(db, path), { rating: 1 }));
    await assertFails(deleteDoc(doc(db, path)));
  });

  it.each([
    ['a rating other than Forgot or Remembered', review({ rating: 2 })],
    ['an unknown exercise', review({ exercise: 'listen' })],
    ['an unknown device', review({ device: 'watch' })],
    ['an answer time that is not whole milliseconds', review({ elapsedMs: 1.5 })],
    ['a memory snapshot with an extra field', review({ before: { s: 1, d: 1, r: 1, x: 1 } })],
  ])('refuses %s', async (_, data) => {
    await assertFails(write(path, data));
  });
});

describe('topics and settings', () => {
  it('accepts a topic of up to 40 characters and deletes it', async () => {
    await assertSucceeds(write('users/alice/topics/t1', topic()));
    await assertFails(write('users/alice/topics/t2', topic({ name: 'a'.repeat(41) })));
    await assertSucceeds(deleteDoc(doc(db, 'users/alice/topics/t1')));
  });

  it('renames a topic only to a name of 1 to 40 characters, and changes nothing else', async () => {
    const path = 'users/alice/topics/t1';
    await seed(env(), path, topic());
    await assertSucceeds(updateDoc(doc(db, path), { name: 'a'.repeat(40) }));
    await assertFails(updateDoc(doc(db, path), { name: '' }));
    await assertFails(updateDoc(doc(db, path), { name: 'a'.repeat(41) }));
    await assertFails(updateDoc(doc(db, path), { name: 7 }));
    await assertFails(updateDoc(doc(db, path), { colour: 'red' }));
  });

  it('accepts settings as a map, and nothing else on the user document', async () => {
    await assertSucceeds(write('users/alice', user()));
    await assertFails(write('users/alice', user({ settings: 'dark' })));
    await assertFails(write('users/alice', user({ role: 'admin' })));
    await assertFails(write('users/alice', user({ updatedAt: '2026-12-05' })));
  });
});
