import { initializeApp } from 'firebase/app';
import {
  FirestoreError,
  getFirestore,
  runTransaction,
  Timestamp,
  type Transaction,
  waitForPendingWrites,
} from 'firebase/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LEASE_MS, NEW_DRAFT } from '~/domain/draft';
import { minutes, NOW } from '~/test/cards';
import { claimDraft } from './drafts';

/**
 * The order of a claim's steps, with the server replaced. The emulator tests
 * (tests/emulator/data/drafts.test.ts) run the same claim against Firestore.
 */
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<typeof import('firebase/firestore')>()),
  runTransaction: vi.fn(),
  waitForPendingWrites: vi.fn(),
}));

// A real Firestore instance, for document references; it never reaches a server here.
const store = { db: getFirestore(initializeApp({ projectId: 'demo-orbit' }, 'drafts')), uid: 'u1' };

/** The Inbox item as the claim transaction reads it. */
const stored = {
  kind: null,
  lang: 'en',
  text: 'regard',
  source: 'text',
  context: {},
  topicIds: [],
  status: 'inbox',
  draft: NEW_DRAFT,
  content: null,
  contentVersion: 1,
  level: null,
  parentId: null,
  siblingKey: 'i1',
  createdAt: Timestamp.fromDate(NOW),
  updatedAt: Timestamp.fromDate(NOW),
  approvedAt: null,
};

/**
 * An error as the SDK makes it. FirestoreError's constructor is not public, and the error it
 * makes is a FirebaseError: FirebaseError's constructor sets its own prototype.
 */
const firestoreError = (code: string) =>
  new (FirestoreError as unknown as new (code: string, message: string) => FirestoreError)(
    code,
    code,
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(runTransaction).mockImplementation(async (_db, update) => {
    const snapshot = { exists: () => true, id: 'i1', data: () => stored, ref: { path: 'i1' } };
    const transaction = { get: async () => snapshot, update: () => transaction };
    return update(transaction as unknown as Transaction);
  });
});

describe('claimDraft', () => {
  it('claims once this device’s writes are saved, with the time read then', async () => {
    let saved = () => {};
    vi.mocked(waitForPendingWrites).mockReturnValue(
      new Promise<void>((resolve) => {
        saved = resolve;
      }),
    );
    let time = NOW;
    const claiming = claimDraft(store, 'i1', 'phone', () => time);
    await Promise.resolve();
    expect(runTransaction).not.toHaveBeenCalled();

    // A long wait: the lease starts when the claim is made, not when it was asked for.
    time = minutes(5);
    saved();
    expect(await claiming).toMatchObject({
      draft: {
        state: 'generating',
        claimId: 'phone',
        leaseUntil: new Date(minutes(5).getTime() + LEASE_MS),
      },
    });
  });

  it('claims nothing, quietly, when the learner signs out during the wait', async () => {
    vi.mocked(waitForPendingWrites).mockRejectedValue(firestoreError('cancelled'));
    expect(await claimDraft(store, 'i1', 'phone', () => NOW)).toBeNull();
    expect(runTransaction).not.toHaveBeenCalled();
  });

  it('passes on any other failure of the wait', async () => {
    const failure = firestoreError('unavailable');
    vi.mocked(waitForPendingWrites).mockRejectedValue(failure);
    await expect(claimDraft(store, 'i1', 'phone', () => NOW)).rejects.toBe(failure);
  });
});
