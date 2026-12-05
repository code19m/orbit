import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { describe, it } from 'vitest';
import { allowlist, useRulesEnv } from '../env';
import { inboxItem, user } from '../fixtures';

const env = useRulesEnv();

describe('access rules (ADR 0009)', () => {
  it('lets an allowlisted user read and write their own tree', async () => {
    await allowlist(env(), 'alice');
    const db = env().authenticatedContext('alice').firestore();
    await assertSucceeds(setDoc(doc(db, 'users/alice'), user()));
    await assertSucceeds(getDoc(doc(db, 'users/alice')));
  });

  it("covers every subcollection of the user's tree", async () => {
    await allowlist(env(), 'alice');
    const alice = env().authenticatedContext('alice').firestore();
    await assertSucceeds(setDoc(doc(alice, 'users/alice/items/i1'), inboxItem()));
    await assertSucceeds(getDoc(doc(alice, 'users/alice/items/i1')));
    const mallory = env().authenticatedContext('mallory').firestore();
    await assertFails(getDoc(doc(mallory, 'users/alice/items/i1')));
    await assertFails(setDoc(doc(mallory, 'users/mallory/items/i1'), inboxItem()));
  });

  it('blocks a signed-in user who is not on the allowlist', async () => {
    const db = env().authenticatedContext('mallory').firestore();
    await assertFails(setDoc(doc(db, 'users/mallory'), user()));
    await assertFails(getDoc(doc(db, 'users/mallory')));
  });

  it("blocks an allowlisted user from another user's tree", async () => {
    await allowlist(env(), 'alice');
    await allowlist(env(), 'bob');
    const db = env().authenticatedContext('alice').firestore();
    await assertFails(getDoc(doc(db, 'users/bob')));
  });

  it('lets a user count only their own items, as Settings does before deleting a topic', async () => {
    await allowlist(env(), 'alice');
    await allowlist(env(), 'bob');
    const db = env().authenticatedContext('alice').firestore();
    const tagged = (uid: string) =>
      query(collection(db, `users/${uid}/items`), where('topicIds', 'array-contains', 't1'));
    await assertSucceeds(getCountFromServer(tagged('alice')));
    await assertFails(getCountFromServer(tagged('bob')));
  });

  it('blocks signed-out access', async () => {
    const db = env().unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'users/alice')));
    await assertFails(getDoc(doc(db, 'access/alice')));
  });

  it('lets a user check only their own allowlist entry, and never change it', async () => {
    await allowlist(env(), 'alice');
    const db = env().authenticatedContext('alice').firestore();
    await assertSucceeds(getDoc(doc(db, 'access/alice')));
    await assertFails(getDoc(doc(db, 'access/bob')));
    await assertFails(getDocs(collection(db, 'access')));
    await assertFails(setDoc(doc(db, 'access/alice'), { addedAt: new Date() }));
    await assertFails(setDoc(doc(db, 'access/mallory'), { addedAt: new Date() }));
  });
});
