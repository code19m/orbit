import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteDoc, doc, type Firestore, setDoc, updateDoc } from 'firebase/firestore';
import { beforeEach, describe, it } from 'vitest';
import { allowlist, useRulesEnv } from '../env';
import { activeItem, card, draft, inboxItem, review, schedule, topic, user } from '../fixtures';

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

  it.each([
    ['an approved item', activeItem()],
    ['an unknown field', { ...inboxItem(), extra: true }],
    ['a missing field', (({ lang: _, ...rest }) => rest)(inboxItem())],
    ['empty text', inboxItem({ text: '' })],
    ['text over 2,000 characters', inboxItem({ text: 'a'.repeat(2001) })],
    ['an unknown kind', inboxItem({ kind: 'idiom' })],
    ['an unknown source', inboxItem({ source: 'email' })],
    ['an unknown context field', inboxItem({ context: { page: 3 } })],
    ['more than 10 topics', inboxItem({ topicIds: Array(11).fill('t') })],
    ['an unknown draft state', inboxItem({ draft: draft({ state: 'queued' }) })],
    ['more than 3 attempts', inboxItem({ draft: draft({ attempts: 4 }) })],
    ['a draft with an unknown field', inboxItem({ draft: { ...draft(), worker: 'x' } })],
    ['a creation time that is not a timestamp', inboxItem({ createdAt: '2026-12-05' })],
  ])('refuses to create %s', async (_, data) => {
    await assertFails(write(path, data));
  });

  it('accepts approval, but not an active item without content or level', async () => {
    await seed(env(), path, inboxItem());
    await assertFails(updateDoc(doc(db, path), { status: 'active', kind: 'vocab' }));
    await assertSucceeds(write(path, activeItem()));
  });

  it('keeps the creation time and sibling group', async () => {
    await seed(env(), path, inboxItem());
    await assertFails(updateDoc(doc(db, path), { createdAt: new Date() }));
    await assertFails(updateDoc(doc(db, path), { siblingKey: 'other' }));
    await assertSucceeds(
      updateDoc(doc(db, path), { text: 'regardless of', updatedAt: new Date() }),
    );
  });

  it('deletes Inbox items only', async () => {
    await seed(env(), path, inboxItem());
    await seed(env(), 'users/alice/items/i2', activeItem());
    await assertSucceeds(deleteDoc(doc(db, path)));
    await assertFails(deleteDoc(doc(db, 'users/alice/items/i2')));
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
  ])('refuses %s', async (_, at, data) => {
    await assertFails(write(at, data));
  });

  it('is never deleted, and keeps its kind', async () => {
    await seed(env(), path, card());
    await assertFails(deleteDoc(doc(db, path)));
    await assertFails(updateDoc(doc(db, path), { kind: 'grammar' }));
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

  it('accepts settings as a map, and nothing else on the user document', async () => {
    await assertSucceeds(write('users/alice', user()));
    await assertFails(write('users/alice', user({ settings: 'dark' })));
    await assertFails(write('users/alice', user({ role: 'admin' })));
  });
});
