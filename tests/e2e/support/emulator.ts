/**
 * The Auth and Firestore emulators, reached over their REST APIs as the project owner
 * (`Authorization: Bearer owner` skips the security rules). Tests use it to set up what the
 * app cannot do itself, such as the allowlist (ADR 0009), and to play "another device".
 *
 * Every helper touches one learner's data only: the emulators may hold someone else's data, so
 * nothing here clears a whole database.
 */

/** The emulator ports in firebase.json, which the app also connects to (src/data/firebase.ts). */
const AUTH = 'http://127.0.0.1:9099';
const FIRESTORE = 'http://127.0.0.1:8080';
const PROJECT = 'demo-orbit';
const DOCUMENTS = `${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents`;
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

/** A Google account in the Auth emulator. */
export interface Learner {
  uid: string;
  email: string;
  name: string;
}

async function call(url: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(
      `${init.method ?? 'GET'} ${url} failed: ${response.status} ${await response.text()}`,
    );
  }
  return response.json();
}

/**
 * Creates a new Google account, as if it had signed in once before. The emulator's sign-in
 * popup then lists it by its email, and its uid is known before the app signs in, so access
 * can be granted first: the app checks the allowlist only when the account signs in.
 */
export async function createLearner(): Promise<Learner> {
  const id = `e2e-${crypto.randomUUID()}`;
  const email = `${id}@example.test`;
  const name = 'Robin Learner';
  const idToken = JSON.stringify({ sub: id, email, name, email_verified: true });
  const body = {
    postBody: `id_token=${encodeURIComponent(idToken)}&providerId=google.com`,
    requestUri: 'http://localhost',
    returnSecureToken: true,
  };
  const result = (await call(
    `${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-key`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
  )) as { localId: string };
  return { uid: result.localId, email, name };
}

/**
 * Removes the account, so the sign-in popup stays short for whoever uses the emulator next.
 * Its data stays: the page may still be open, and nothing else reads it.
 */
export async function deleteLearner(learner: Learner): Promise<void> {
  await call(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:delete`, {
    method: 'POST',
    headers: OWNER,
    body: JSON.stringify({ localId: learner.uid }),
  });
}

/** Adds the account to the allowlist, as the owner does in the Firebase console. */
export async function grantAccess(learner: Learner): Promise<void> {
  const fields = {
    addedAt: { timestampValue: new Date().toISOString() },
    note: { stringValue: 'e2e' },
  };
  await call(`${DOCUMENTS}/access/${learner.uid}`, {
    method: 'PATCH',
    headers: OWNER,
    body: JSON.stringify({ fields }),
  });
}

/**
 * Another device discards an Inbox item, writing what `discardItem` in src/data/items.ts
 * writes. The item leaves the Inbox, which is how a screen notices that it was handled.
 */
export async function discardElsewhere(learner: Learner, itemId: string): Promise<void> {
  const fields = {
    status: { stringValue: 'archived' },
    updatedAt: { timestampValue: new Date().toISOString() },
  };
  const mask = 'updateMask.fieldPaths=status&updateMask.fieldPaths=updatedAt';
  await call(`${DOCUMENTS}/users/${learner.uid}/items/${encodeURIComponent(itemId)}?${mask}`, {
    method: 'PATCH',
    headers: OWNER,
    body: JSON.stringify({ fields }),
  });
}
