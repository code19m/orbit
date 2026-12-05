import { FirebaseError } from 'firebase/app';
import { runTransaction, waitForPendingWrites } from 'firebase/firestore';
import type { Proposal } from '~/domain/content';
import { canClaim, claim, complete, type Draft, fail, holdsClaim } from '~/domain/draft';
import { LIMITS } from '~/domain/model';
import { cutText } from '~/domain/text';
import { readDoc } from './convert';
import { type Item, parseItem } from './schemas';
import { itemRef, type UserStore } from './store';

/**
 * The draft worker's storage (architecture.md §5). Each step is a transaction that applies the
 * rules in domain/draft.ts to the item as it is now, so two devices never draft the same item
 * and a late result never overwrites a newer claim.
 */

/** Applies `change` when the item is still in the Inbox and `allowed` holds; else does nothing. */
async function changeDraft(
  store: UserStore,
  itemId: string,
  allowed: (draft: Draft) => boolean,
  change: (draft: Draft) => Draft,
  now: Date,
): Promise<Item | null> {
  return runTransaction(store.db, async (tx) => {
    const ref = itemRef(store, itemId);
    const item = readDoc(await tx.get(ref), parseItem);
    if (item?.status !== 'inbox' || !allowed(item.draft)) return null;
    const draft = change(item.draft);
    // The topics as read: a damaged id is dropped, so the rules accept the write.
    tx.update(ref, { draft, topicIds: item.topicIds, updatedAt: now });
    return { ...item, draft, updatedAt: now };
  });
}

/**
 * Claims an item for drafting on this device. Returns the item as the claim transaction read
 * it, with the new claim, so the worker drafts from exactly what it claimed. Returns null when
 * it is not claimable now (another device holds it, it waits for a retry, or it is done), and
 * when the learner signs out before the claim starts.
 *
 * It first waits until this device's own writes reach the server. The worker finds a new
 * capture in the Inbox listener before its write is saved, and the transaction reads the
 * server. Without the wait, the transaction would find no item: usually the claim is refused,
 * and the worker tries again after a pause. When the capture lands while the transaction
 * commits, the commit fails instead (409, already exists, as the transaction read the item as
 * missing) and the SDK runs the transaction again.
 *
 * The worker claims only while online, so the wait is short. `now` is read after it, so a long
 * wait does not shorten the lease.
 */
export async function claimDraft(
  store: UserStore,
  itemId: string,
  claimId: string,
  now: () => Date,
): Promise<Item | null> {
  try {
    await waitForPendingWrites(store.db);
  } catch (error) {
    // A sign-out ends the wait (CANCELLED): the writes were the last learner's, and there is no
    // claim. The SDK's errors are FirebaseErrors: their constructor drops FirestoreError's
    // prototype, so `instanceof FirestoreError` is never true.
    if (error instanceof FirebaseError && error.code === 'cancelled') return null;
    throw error;
  }
  const time = now();
  return changeDraft(
    store,
    itemId,
    (draft) => canClaim(draft, time),
    (draft) => claim(draft, claimId, time),
    time,
  );
}

/** Stores a validated proposal. Returns false when this device no longer holds the claim. */
export async function completeDraft(
  store: UserStore,
  itemId: string,
  claimId: string,
  proposal: Proposal,
  provenance: { model: string; promptVersion: number },
  now: Date,
): Promise<boolean> {
  const item = await changeDraft(
    store,
    itemId,
    (draft) => holdsClaim(draft, claimId),
    (draft) => complete(draft, proposal, provenance, now),
    now,
  );
  return item !== null;
}

/** Records a failed attempt and when to try again. Returns false when the claim was lost. */
export async function failDraft(
  store: UserStore,
  itemId: string,
  claimId: string,
  error: string,
  now: Date,
): Promise<boolean> {
  const item = await changeDraft(
    store,
    itemId,
    (draft) => holdsClaim(draft, claimId),
    (draft) => fail(draft, cutText(error, LIMITS.draftError), now),
    now,
  );
  return item !== null;
}
