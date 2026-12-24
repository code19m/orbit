import {
  disableNetwork,
  enableNetwork,
  type Firestore,
  getDocsFromCache,
  type Transaction,
  type TransactionOptions,
} from 'firebase/firestore';
import { describe, expect, it, vi } from 'vitest';
import { claimDraft, completeDraft, failDraft } from '~/data/drafts';
import { approveItem, captureMany } from '~/data/items';
import { itemsRef } from '~/data/store';
import type { Proposal, VocabContent } from '~/domain/content';
import { LEASE_MS } from '~/domain/draft';
import { LIMITS } from '~/domain/model';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { NOW, vocabContent } from '../fixtures';
import { storedItem, useStore } from './store';

/** Runs of a transaction's body. A commit the server refuses runs the body again. */
const transactions = vi.hoisted(() => ({ runs: 0 }));
vi.mock('firebase/firestore', async (original) => {
  const firestore = await original<typeof import('firebase/firestore')>();
  return {
    ...firestore,
    runTransaction: <T>(
      db: Firestore,
      update: (transaction: Transaction) => Promise<T>,
      options?: TransactionOptions,
    ) =>
      firestore.runTransaction(
        db,
        (transaction) => {
          transactions.runs += 1;
          return update(transaction);
        },
        options,
      ),
  };
});

const { store, schedulers } = useStore();
const at = (ms: number) => new Date(NOW.getTime() + ms);
const provenance = { model: 'gemini-test', promptVersion: 1 };
const proposal = {
  kind: 'vocab',
  content: vocabContent() as VocabContent,
  level: 'master',
} satisfies Proposal;

/** A plain write, which the server may get after the claim is asked for. */
const capture = async () => (await captureMany(store(), ['regard'], NOW))[0] as string;
const draftOf = async (id: string) => (await storedItem(store(), id))?.draft;

describe('draft storage', () => {
  it('lets one device at a time draft an item', async () => {
    const id = await capture();
    expect(await claimDraft(store(), id, 'phone', () => NOW)).toMatchObject({
      draft: { state: 'generating', claimId: 'phone', attempts: 1, leaseUntil: at(LEASE_MS) },
    });
    expect(await claimDraft(store(), id, 'laptop', () => at(1000))).toBeNull();
  });

  it('stores the proposal for the claim holder only', async () => {
    const id = await capture();
    await claimDraft(store(), id, 'phone', () => NOW);
    // The phone went quiet; after its lease the laptop takes over.
    await claimDraft(store(), id, 'laptop', () => at(LEASE_MS));
    expect(await completeDraft(store(), id, 'phone', proposal, provenance, at(LEASE_MS + 1))).toBe(
      false,
    );
    expect(await draftOf(id)).toMatchObject({ state: 'generating', claimId: 'laptop' });

    expect(await completeDraft(store(), id, 'laptop', proposal, provenance, at(LEASE_MS + 2))).toBe(
      true,
    );
    expect(await draftOf(id)).toMatchObject({
      state: 'ready',
      claimId: null,
      model: 'gemini-test',
      proposal: { kind: 'vocab', level: 'master' },
    });
  });

  it('claims a new capture once its write is saved, in one run, from the time it claims', async () => {
    // As the worker meets it: the listener shows a capture before the server has it. The
    // network is off, so the write waits on this device until the claim has started.
    const { db } = store();
    await disableNetwork(db);
    try {
      const saving = capture();
      const [shown] = (await getDocsFromCache(itemsRef(store()))).docs;
      if (shown === undefined) throw new Error('The capture is not in the local cache');
      let time = NOW;
      transactions.runs = 0;
      const claiming = claimDraft(store(), shown.id, 'phone', () => time);
      // Time passes while the write waits: the lease starts when the claim is made.
      time = at(60_000);
      await enableNetwork(db);

      expect(await claiming).toMatchObject({
        draft: { state: 'generating', claimId: 'phone', leaseUntil: at(60_000 + LEASE_MS) },
      });
      // Without the wait the transaction reads no item. It is then refused, or, when the
      // capture lands as it commits, its commit fails (409, already exists) and it runs again.
      expect(transactions.runs).toBe(1);
      expect(await saving).toBe(shown.id);
      expect(await draftOf(shown.id)).toMatchObject({ state: 'generating', claimId: 'phone' });
    } finally {
      await enableNetwork(db);
    }
  });

  it('records a failure with the time of the next attempt', async () => {
    const id = await capture();
    await claimDraft(store(), id, 'phone', () => NOW);
    expect(await failDraft(store(), id, 'phone', 'quota', at(5))).toBe(true);
    expect(await draftOf(id)).toMatchObject({
      state: 'failed',
      error: 'quota',
      retryAt: at(30_005),
    });
    expect(await claimDraft(store(), id, 'phone', () => at(10))).toBeNull();
    expect(await claimDraft(store(), id, 'phone', () => at(30_005))).not.toBeNull();
  });

  it('cuts a long failure reason without splitting a character', async () => {
    const id = await capture();
    await claimDraft(store(), id, 'phone', () => NOW);
    const reason = `${'e'.repeat(LIMITS.draftError - 1)}🙂 and more`;
    expect(await failDraft(store(), id, 'phone', reason, at(5))).toBe(true);
    expect((await draftOf(id))?.error).toBe('e'.repeat(LIMITS.draftError - 1));
  });

  it('never drafts an item that has left the Inbox', async () => {
    const id = await capture();
    const approval = {
      approved: { kind: 'vocab' as const, content: proposal.content },
      level: 'recognize' as const,
      topicIds: [],
      revision: 0,
    };
    await approveItem(store(), id, approval, DEFAULT_SETTINGS.retention, schedulers, NOW);
    expect(await claimDraft(store(), id, 'phone', () => NOW)).toBeNull();
  });

  it('keeps a card written by hand when an attempt ends after its approval', async () => {
    // The first attempt failed; the next one starts while the learner writes the card.
    const id = await capture();
    await claimDraft(store(), id, 'phone', () => NOW);
    await failDraft(store(), id, 'phone', 'quota', at(5));
    await claimDraft(store(), id, 'laptop', () => at(30_005));
    const written = {
      question: 'What does regard mean here?',
      summary: 'To think of someone in a certain way.',
      keyPoints: ['It is a verb here.'],
    };
    const approval = {
      approved: { kind: 'question' as const, content: written },
      level: 'recognize' as const,
      topicIds: [],
      revision: 0,
    };
    await approveItem(store(), id, approval, DEFAULT_SETTINGS.retention, schedulers, at(40_000));

    expect(await completeDraft(store(), id, 'laptop', proposal, provenance, at(41_000))).toBe(
      false,
    );
    expect(await failDraft(store(), id, 'laptop', 'quota', at(42_000))).toBe(false);
    expect(await storedItem(store(), id)).toMatchObject({
      status: 'active',
      kind: 'question',
      content: written,
      // Kept as the record of how the card was made: the AI wrote no proposal for it.
      draft: { state: 'generating', claimId: 'laptop', proposal: null, model: null },
    });
  });
});
