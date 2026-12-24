import * as v from 'valibot';
import { createFakeClient, FAKE_MODEL } from '~/ai/fake';
import { PROMPT_VERSION } from '~/ai/prompts';
import { retentionFor, templatesFor } from '~/domain/cards';
import { CONTENT_SCHEMAS } from '~/domain/content';
import { claim, complete, NEW_DRAFT } from '~/domain/draft';
import { exerciseFor } from '~/domain/exercise';
import type { ItemKind, Level, Rating, Template } from '~/domain/model';
import { createSchedulers, type Schedule } from '~/domain/scheduler';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { ENGLISH, listedTopicId, topicIdsFor } from '~/domain/topics';

/**
 * The Auth and Firestore emulators, reached over their REST APIs as the project owner
 * (`Authorization: Bearer owner` skips the security rules). Tests use it to set up what the
 * app cannot do itself, such as the allowlist (ADR 0009), to store what a test does not drive
 * through the screens, and to play "another device".
 *
 * Every helper touches one learner's data only: the emulators may hold someone else's data, so
 * nothing here clears a whole database.
 */

/** The emulator ports in firebase.json, which the app also connects to (src/data/firebase.ts). */
const AUTH = 'http://127.0.0.1:9099';
const FIRESTORE = 'http://127.0.0.1:8080';
const PROJECT = 'demo-orbit';
const DATABASE = `projects/${PROJECT}/databases/(default)`;
const DOCUMENTS = `${FIRESTORE}/v1/${DATABASE}/documents`;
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

// Stored documents ----------------------------------------------------------------------------

/** A field value in the Firestore REST API. */
type Value = Record<string, unknown>;
type Fields = Record<string, Value>;

/** A value as the Firestore SDK stores it: a whole number as an integer, a Date as a timestamp. */
function toValue(value: unknown): Value {
  if (value === null) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toValue) } };
  switch (typeof value) {
    case 'boolean':
      return { booleanValue: value };
    case 'string':
      return { stringValue: value };
    case 'number':
      return Number.isSafeInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
    case 'object':
      return { mapValue: { fields: toFields(value as Record<string, unknown>) } };
    default:
      throw new Error(`Cannot store ${String(value)}`);
  }
}

/** A document's fields. A field that is undefined is left out, as the SDK leaves it out. */
function toFields(data: Record<string, unknown>): Fields {
  return Object.fromEntries(
    Object.entries(data)
      .filter(([, field]) => field !== undefined)
      .map(([key, field]) => [key, toValue(field)]),
  );
}

function fromValue(value: Value): unknown {
  if ('timestampValue' in value) return new Date(value.timestampValue as string);
  if ('integerValue' in value || 'doubleValue' in value) {
    return Number(value.integerValue ?? value.doubleValue);
  }
  if ('mapValue' in value) return fromFields((value.mapValue as { fields?: Fields }).fields ?? {});
  if ('arrayValue' in value) {
    return ((value.arrayValue as { values?: Value[] }).values ?? []).map(fromValue);
  }
  if ('nullValue' in value) return null;
  return value.booleanValue ?? value.stringValue;
}

function fromFields(fields: Fields): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, fromValue(field)]));
}

/** A document's name in a commit. */
const documentName = (path: string) => `${DATABASE}/documents/${path}`;

/** A new document id, shaped like the SDK's: 20 letters and digits. */
const newId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 20);

/** Writes all or nothing, as the app's transactions and batched writes do. */
async function commit(writes: readonly unknown[]): Promise<void> {
  await call(`${DOCUMENTS}:commit`, {
    method: 'POST',
    headers: OWNER,
    body: JSON.stringify({ writes }),
  });
}

/** A new document at `path`; the commit fails if one is there. */
const create = (path: string, data: Record<string, unknown>) => ({
  update: { name: documentName(path), fields: toFields(data) },
  currentDocument: { exists: false },
});

/** An item to store as approved. Its card is what the fake AI drafts for its text. */
export interface Approved {
  text: string;
  /** The kind chosen at capture; without it the fake AI decides from the text. */
  kind?: ItemKind;
  /** The level chosen at approval; without it the fake AI's suggestion. */
  level?: Level;
  /**
   * Topics by name, for a question; words and grammar are always English. A name is one topic
   * of the learner's list, added with the first item that has it.
   */
  topics?: readonly string[];
  /**
   * In place of `topics`: a topic by name, stored as versions before the topic list did for
   * items of any kind (ADR 0019).
   */
  oldTopic?: string;
}

/**
 * Stores items as if each had been captured, drafted by the fake AI and approved in the Inbox
 * ten minutes ago, oldest first and a second apart: each item with its topics and its cards,
 * as `approveItem` in src/data/items.ts writes them, in one commit. Returns the item ids, in
 * the same order.
 */
export async function storeApproved(
  learner: Learner,
  items: readonly Approved[],
): Promise<string[]> {
  const ai = createFakeClient();
  const schedulers = createSchedulers();
  const { translationLanguages, retention } = DEFAULT_SETTINGS;
  const user = `users/${learner.uid}`;
  const topics = new Map<string, string>();
  const writes: unknown[] = [];
  const ids: string[] = [];
  const first = Date.now() - 10 * 60_000 - items.length * 1000;
  const topicId = (name: string, newTopicId: () => string, createdAt: Date) => {
    const known = topics.get(name);
    if (known !== undefined) return known;
    const id = newTopicId();
    topics.set(name, id);
    writes.push(create(`${user}/topics/${id}`, { name, createdAt }));
    return id;
  };
  // English is stored once the app has moved the old topics.
  if (items.every((item) => item.oldTopic === undefined)) {
    topicId(ENGLISH.name, () => ENGLISH.id, new Date(first));
  }

  for (const [index, wanted] of items.entries()) {
    const id = newId();
    const at = new Date(first + index * 1000);
    const proposal = await ai.draft({
      text: wanted.text,
      kind: wanted.kind ?? null,
      languages: translationLanguages,
      aboutMe: '',
      topics: [],
    });
    const level = wanted.level ?? proposal.level;
    const chosen = (wanted.topics ?? []).map((name) =>
      topicId(name, () => listedTopicId(newId()), at),
    );
    const topicIds =
      wanted.oldTopic === undefined
        ? topicIdsFor(proposal.kind, chosen)
        : [topicId(wanted.oldTopic, newId, at)];
    const provenance = { model: FAKE_MODEL, promptVersion: PROMPT_VERSION };
    writes.push(
      create(`${user}/items/${id}`, {
        kind: proposal.kind,
        lang: 'en',
        text: wanted.text,
        source: 'text',
        context: {},
        topicIds,
        status: 'active',
        draft: complete(claim(NEW_DRAFT, newId(), at), proposal, provenance, at),
        content: v.parse(CONTENT_SCHEMAS[proposal.kind], proposal.content),
        contentVersion: 1,
        level,
        parentId: null,
        siblingKey: id,
        createdAt: at,
        updatedAt: at,
        approvedAt: at,
      }),
    );
    const target = retentionFor(level, retention);
    const scheduler = await schedulers.get(target);
    for (const template of templatesFor(proposal.kind, level)) {
      const cardId = `${id}-${template}`;
      writes.push(
        create(`${user}/cards/${cardId}`, {
          itemId: id,
          template,
          kind: proposal.kind,
          siblingKey: id,
          topicIds,
          suspended: false,
          retention: target,
          rotation: 0,
          fsrs: scheduler.newSchedule(cardId, at),
          createdAt: at,
        }),
      );
    }
    ids.push(id);
  }
  await commit(writes);
  return ids;
}

/** How many grades the server has of the learner. */
export async function storedGrades(learner: Learner): Promise<number> {
  const reviews = `${DOCUMENTS}/users/${learner.uid}/reviews?pageSize=100`;
  const { documents = [] } = (await call(reviews, { headers: OWNER })) as { documents?: unknown[] };
  return documents.length;
}

/**
 * Another device grades one of the item's cards now, writing what `recordReview` in
 * src/data/reviews.ts writes: the card's next schedule and the memory target it used, and the
 * review log entry, together. The exercise comes from the card's stability before the review,
 * as in the app. The target is the card's stored one: these learners keep the default targets
 * and their items' levels, so it is the one the app would use.
 *
 * It does not make `recordReview`'s own checks (the review id, and that the card is still as
 * the session read it): the other device is the one that gets there first. A session on this
 * page that read the card before is the one those checks must stop.
 */
export async function practiseElsewhere(
  learner: Learner,
  itemId: string,
  template: Template,
  rating: Rating,
): Promise<void> {
  const cardId = `${itemId}-${template}`;
  const path = `users/${learner.uid}/cards/${cardId}`;
  const stored = (await call(`${DOCUMENTS}/${path}`, { headers: OWNER })) as { fields: Fields };
  const card = fromFields(stored.fields) as { retention: number; fsrs: Schedule };
  const now = new Date();
  const scheduler = await createSchedulers().get(card.retention);
  const { schedule, before } = scheduler.review(card.fsrs, cardId, rating, now);
  await commit([
    {
      update: {
        name: documentName(path),
        fields: toFields({ fsrs: schedule, retention: scheduler.retention }),
      },
      updateMask: { fieldPaths: ['fsrs', 'retention'] },
      updateTransforms: [{ fieldPath: 'rotation', increment: toValue(1) }],
      currentDocument: { exists: true },
    },
    create(`users/${learner.uid}/reviews/${newId()}`, {
      cardId,
      itemId,
      rating,
      exercise: exerciseFor(template, card.fsrs.stability),
      reviewedAt: now,
      elapsedMs: 6000,
      before,
      sessionId: crypto.randomUUID(),
      device: 'mobile',
    }),
  ]);
}
