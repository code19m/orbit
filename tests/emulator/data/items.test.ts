import { doc, getDocFromServer, getDocsFromServer, setDoc, updateDoc } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { PartialSaveError, WRITES_PER_BATCH, writeInBatches } from '~/data/batch';
import { newCardsStream } from '~/data/cards';
import { claimDraft, failDraft } from '~/data/drafts';
import {
  approveItem,
  archiveItem,
  CaptureError,
  captureItem,
  captureMany,
  captureOnce,
  captureRelated,
  changeLevel,
  DraftChangedError,
  discardItem,
  editCapture,
  inboxStream,
  NotInInboxError,
  newItemId,
  redraft,
  removeItem,
  restoreItem,
  setKind,
  setTopics,
  splitItem,
  updateContent,
} from '~/data/items';
import type { Item } from '~/data/schemas';
import { itemsRef, topicRef } from '~/data/store';
import { type GrammarContent, LIST_LIMITS, type VocabContent } from '~/domain/content';
import { LIMITS } from '~/domain/model';
import type { Schedulers } from '~/domain/scheduler';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { activeItem, card, grammarContent, inboxItem, NOW, vocabContent } from '../fixtures';
import { nextValue, storedCards, storedItem, storedTopics, storeTopics, useStore } from './store';

const { env, store, schedulers } = useStore();
const retention = DEFAULT_SETTINGS.retention;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const approved = (level: 'recognize' | 'master' = 'master', topicIds: string[] = []) => ({
  approved: { kind: 'vocab' as const, content: vocabContent() as VocabContent },
  level,
  topicIds,
  revision: 0,
});

async function capturedAndApproved(level: 'recognize' | 'master' = 'master') {
  const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
  await approveItem(store(), id, approved(level), retention, schedulers, NOW);
  return id;
}

/** An Inbox item whose first draft attempt failed. */
async function failedDraft() {
  const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
  await claimDraft(store(), id, 'phone', () => NOW);
  await failDraft(store(), id, 'phone', 'quota', NOW);
  return id;
}

const item = async (id: string) => (await storedItem(store(), id)) as Item;
const cardsOf = (id: string) => storedCards(store(), id);
/** Text one code unit over `max`, whose last character (an emoji) straddles the limit. */
const straddling = (max: number) => `${'a'.repeat(max - 1)}🙂b`;

describe('capture', () => {
  it('saves a capture to the Inbox as its own sibling group, oldest first', async () => {
    const first = await captureItem(store(), { text: 'regardless', source: 'text' }, NOW);
    const second = await captureItem(
      store(),
      { text: 'put off', source: 'share', context: { source: 'https://ex.com' } },
      later(1),
    );
    const inbox = await nextValue(inboxStream(store()), (items) => items.length === 2);
    expect(inbox.map((entry) => entry.id)).toEqual([first, second]);
    expect(inbox[0]).toMatchObject({
      kind: null,
      content: null,
      siblingKey: first,
      draft: { state: 'pending', attempts: 0 },
      createdAt: NOW,
    });
    expect(inbox[1]?.context).toEqual({ source: 'https://ex.com' });
  });

  it('stores the kind chosen at capture in the same write, and drafting reads it', async () => {
    const id = await captureItem(
      store(),
      { text: 'present perfect', source: 'text', kind: 'grammar' },
      NOW,
    );
    // Revision 0: the kind came with the capture, not with a later change that restarts it.
    expect(await item(id)).toMatchObject({
      kind: 'grammar',
      content: null,
      status: 'inbox',
      draft: { state: 'pending', revision: 0 },
      updatedAt: NOW,
    });
    expect(await claimDraft(store(), id, 'phone', () => NOW)).toMatchObject({ kind: 'grammar' });
  });

  it('saves a capture under an id made on the device, once, however often it is tried', async () => {
    const id = newItemId(store());
    const shared = {
      text: 'regardless',
      source: 'share' as const,
      context: { source: 'https://ex.com' },
    };
    await captureOnce(store(), id, shared, NOW);
    await claimDraft(store(), id, 'phone', () => NOW);

    // The same share again, with the very same data: a plain set would pass the rules as an
    // update and start the draft over. Then other data under the same id.
    await captureOnce(store(), id, shared, NOW);
    await captureOnce(store(), id, { ...shared, text: 'something else' }, later(1));

    expect(await item(id)).toMatchObject({
      text: 'regardless',
      source: 'share',
      context: { source: 'https://ex.com' },
      siblingKey: id,
      createdAt: NOW,
      draft: { state: 'generating', claimId: 'phone', attempts: 1 },
    });
    expect((await getDocsFromServer(itemsRef(store()))).size).toBe(1);
  });

  it('saves the most lines Paste many allows, and lists them as they were pasted', async () => {
    const texts = Array.from({ length: 200 }, (_, i) => `word ${i}`);
    const ids = await captureMany(store(), texts, NOW);
    const inbox = await nextValue(inboxStream(store()), (items) => items.length === 200);
    expect(inbox.map((entry) => entry.id)).toEqual(ids);
    expect(inbox.map((entry) => entry.text)).toEqual(texts);
  });

  it('keeps the batches saved before a refused one, and says how many', async () => {
    const entries = Array.from({ length: WRITES_PER_BATCH + 5 }, (_, i) => i);
    const refused = WRITES_PER_BATCH + 2;
    const save = writeInBatches(
      store(),
      entries.map((i) => [i]),
      (batch, i) => {
        const data = i === refused ? inboxItem({ text: '' }) : inboxItem({ siblingKey: `i${i}` });
        batch.set(doc(itemsRef(store()), `i${i}`), data);
      },
    );
    await expect(save).rejects.toThrow(PartialSaveError);
    await expect(save).rejects.toMatchObject({ saved: WRITES_PER_BATCH, total: entries.length });
    expect((await getDocsFromServer(itemsRef(store()))).size).toBe(WRITES_PER_BATCH);
  });

  it('reports the cause itself when the first batch is refused and nothing was saved', async () => {
    const save = writeInBatches(store(), [[0], [1]], (batch, i) => {
      batch.set(doc(itemsRef(store()), `i${i}`), inboxItem({ text: '' }));
    });
    await expect(save).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('puts related terms in the parent’s sibling group, each once, however often it is tried', async () => {
    const parent = await capturedAndApproved();
    const group = { id: parent, siblingKey: parent };
    const related = [
      { id: newItemId(store()), term: 'regardless' },
      { id: newItemId(store()), term: 'regarding' },
    ];
    await captureRelated(store(), group, related, NOW);
    await claimDraft(store(), related[0]?.id as string, 'phone', () => NOW);

    // Try again after an error whose write was in fact stored: the same ids, so nothing new,
    // and the draft already started is not started over.
    await captureRelated(store(), group, related, later(1));

    expect(await item(related[0]?.id as string)).toMatchObject({
      text: 'regardless',
      parentId: parent,
      siblingKey: parent,
      createdAt: NOW,
      draft: { state: 'generating', claimId: 'phone' },
    });
    // In the order the learner sees the words, not by their random ids.
    const inbox = await nextValue(inboxStream(store()));
    expect(inbox.map((entry) => entry.text)).toEqual(['regardless', 'regarding']);
  });

  it('undoes a capture, but never deletes an approved item', async () => {
    const inbox = await captureItem(store(), { text: 'x', source: 'text' }, NOW);
    await removeItem(store(), inbox);
    expect(await storedItem(store(), inbox)).toBeNull();
    const kept = await capturedAndApproved();
    await expect(removeItem(store(), kept)).rejects.toThrow(NotInInboxError);
  });
});

describe('Inbox changes', () => {
  it('edits a capture: tidies the text, cuts the context sentence and drafts again', async () => {
    const id = await failedDraft();
    const sentence = straddling(LIMITS.contextSentence);
    await editCapture(store(), id, { text: '  regardless   of ', context: { sentence } }, later(1));
    expect(await item(id)).toMatchObject({
      text: 'regardless of',
      // Cut before the emoji, which would otherwise be split in half.
      context: { sentence: 'a'.repeat(LIMITS.contextSentence - 1) },
      // A new revision, so the draft worker can tell it from the first, failed draft.
      draft: { state: 'pending', attempts: 0, error: null, revision: 1 },
      updatedAt: later(1),
    });
  });

  it('refuses to save an edit with empty text, with a reason the app can show', async () => {
    const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
    await expect(editCapture(store(), id, { text: ' \n ' }, later(1))).rejects.toEqual(
      new CaptureError('empty'),
    );
    expect((await item(id)).text).toBe('regard');
  });

  it('sets the kind and drafts again', async () => {
    const id = await failedDraft();
    await setKind(store(), id, 'grammar', later(1));
    expect(await item(id)).toMatchObject({
      kind: 'grammar',
      draft: { state: 'pending', attempts: 0, error: null },
    });
  });

  it('drafts again after a failure, from the beginning', async () => {
    const id = await failedDraft();
    await redraft(store(), id, later(1));
    expect((await item(id)).draft).toMatchObject({
      state: 'pending',
      attempts: 0,
      error: null,
      retryAt: null,
    });
  });

  type InboxChange = [what: string, change: (id: string) => Promise<void>];
  const inboxChanges: InboxChange[] = [
    ['edit', (id) => editCapture(store(), id, { text: 'regardless' }, later(5))],
    ['set the kind of', (id) => setKind(store(), id, 'question', later(5))],
    ['draft again', (id) => redraft(store(), id, later(5))],
    ['discard', (id) => discardItem(store(), id, later(5))],
  ];
  const approve: InboxChange = [
    'approve',
    (id) => approveItem(store(), id, approved(), retention, schedulers, later(5)),
  ];

  it.each(inboxChanges)(
    'refuses to %s an item another device approved meanwhile',
    async (_, change) => {
      const id = await capturedAndApproved();
      await expect(change(id)).rejects.toThrow(NotInInboxError);
      expect(await item(id)).toMatchObject({ status: 'active', kind: 'vocab', text: 'regard' });
    },
  );

  it.each([...inboxChanges, approve])(
    'says an item deleted on another device is not in the Inbox, asked to %s it',
    async (_, change) => {
      // Undo of the capture on the other device deleted it.
      const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
      await removeItem(store(), id);
      await expect(change(id)).rejects.toThrow(NotInInboxError);
      expect(await storedItem(store(), id)).toBeNull();
    },
  );
});

describe('approval and level', () => {
  it('creates the cards for the level, due at once, with the memory target', async () => {
    const id = await capturedAndApproved('master');
    const cards = await cardsOf(id);
    expect(Object.keys(cards).sort()).toEqual(['recall', 'recognize']);
    expect(cards.recall).toMatchObject({
      id: `${id}-recall`,
      kind: 'vocab',
      siblingKey: id,
      suspended: false,
      retention: retention.master,
      rotation: 0,
      createdAt: NOW,
      fsrs: { dueAt: NOW, state: 0 },
    });
    expect(await item(id)).toMatchObject({
      status: 'active',
      level: 'master',
      approvedAt: NOW,
      content: { term: 'regard' },
    });
  });

  it('copies the topics to the cards, without repeats and at most 10', async () => {
    const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
    const eleven = Array.from({ length: 11 }, (_, i) => `t${i}`);
    await storeTopics(store(), eleven);
    const topics = ['t0', 't0', ...eleven];
    await approveItem(store(), id, approved('master', topics), retention, schedulers, NOW);
    const expected = eleven.slice(0, LIMITS.topicsPerItem);
    expect((await item(id)).topicIds).toEqual(expected);
    const cards = await cardsOf(id);
    expect(cards.recognize?.topicIds).toEqual(expected);
    expect(cards.recall?.topicIds).toEqual(expected);
  });

  it('creates new topics with the approval, and uses a known topic of the same name', async () => {
    const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
    await setDoc(topicRef(store(), 'work'), { name: 'Work', createdAt: NOW });
    const known = [{ id: 'work', name: 'Work', createdAt: NOW }];
    const approval = {
      ...approved('master', ['work']),
      newTopics: { names: ['Phrasal  verbs', 'work', 'phrasal VERBS'], known },
    };
    await approveItem(store(), id, approval, retention, schedulers, NOW);

    const topics = await storedTopics(store());
    expect(topics.map((topic) => topic.name)).toEqual(['Phrasal verbs', 'Work']);
    const created = topics.find((topic) => topic.name === 'Phrasal verbs')?.id;
    expect((await item(id)).topicIds).toEqual(['work', created]);
    expect((await cardsOf(id)).recall?.topicIds).toEqual(['work', created]);
  });

  it('leaves out a topic deleted since the list on screen was read', async () => {
    const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
    await storeTopics(store(), ['work']);
    // The screen still lists Travel, which another device has deleted.
    const known = [
      { id: 'gone', name: 'Travel', createdAt: NOW },
      { id: 'work', name: 'Topic work', createdAt: NOW },
    ];
    const approval = {
      ...approved('master', ['gone', 'work']),
      newTopics: { names: ['Travel'], known },
    };
    await approveItem(store(), id, approval, retention, schedulers, NOW);

    // The chosen id is dropped; the name becomes a new topic.
    const travel = (await storedTopics(store())).find((topic) => topic.name === 'Travel')?.id;
    expect(travel).toBeDefined();
    expect(travel).not.toBe('gone');
    expect((await item(id)).topicIds).toEqual(['work', travel]);
    expect((await cardsOf(id)).recall?.topicIds).toEqual(['work', travel]);
  });

  it('leaves no new topic behind when the approval fails after choosing its topics', async () => {
    const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
    const failure = new Error('The scheduler did not load.');
    // The scheduler loads on demand, after the topics are chosen in the transaction.
    const unloaded: Schedulers = { ...schedulers, get: () => Promise.reject(failure) };
    const approval = { ...approved('master'), newTopics: { names: ['Phrasal verbs'], known: [] } };
    await expect(approveItem(store(), id, approval, retention, unloaded, NOW)).rejects.toBe(
      failure,
    );
    expect(await storedTopics(store())).toEqual([]);
    expect((await item(id)).status).toBe('inbox');
  });

  it('approves content whose optional field the AI left blank', async () => {
    const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
    const content = { ...vocabContent(), register: ' ' } as VocabContent;
    await approveItem(
      store(),
      id,
      { approved: { kind: 'vocab', content }, level: 'recognize', topicIds: [], revision: 0 },
      retention,
      schedulers,
      NOW,
    );
    const stored = (await item(id)).content as VocabContent;
    expect(stored.term).toBe('regard');
    expect('register' in stored).toBe(false);
  });

  it('approves a word card the learner wrote without IPA, and reads it back', async () => {
    // Write it yourself: the AI could not draft the item.
    const id = await failedDraft();
    const content = { ...vocabContent(), ipa: { us: '', uk: '' } } as VocabContent;
    const { revision } = (await item(id)).draft;
    await approveItem(
      store(),
      id,
      { approved: { kind: 'vocab', content }, level: 'master', topicIds: [], revision },
      retention,
      schedulers,
      NOW,
    );
    // Read through the item schema, which reads content it refuses as none.
    expect(await item(id)).toMatchObject({
      status: 'active',
      content: { term: 'regard', ipa: { us: '', uk: '' } },
    });
    expect(Object.keys(await cardsOf(id)).sort()).toEqual(['recall', 'recognize']);
  });

  it('refuses to approve a draft that was restarted after the learner saw it', async () => {
    const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
    const seen = (await item(id)).draft.revision;
    // Meanwhile the capture is edited on the other device, so the draft starts again.
    await editCapture(store(), id, { text: 'regardless' }, later(1));
    const approval = { ...approved('recognize'), revision: seen };
    await expect(
      approveItem(store(), id, approval, retention, schedulers, later(2)),
    ).rejects.toEqual(new DraftChangedError());
    expect(await item(id)).toMatchObject({ status: 'inbox', content: null, approvedAt: null });
    expect(await cardsOf(id)).toEqual({});
  });

  it('approves only once, so a second device cannot reset the cards', async () => {
    const id = await capturedAndApproved();
    await expect(
      approveItem(store(), id, approved(), retention, schedulers, later(5)),
    ).rejects.toThrow(NotInInboxError);
  });

  it('suspends the recall card at Recognize and resumes it with its history at Master', async () => {
    const id = await capturedAndApproved('master');
    const before = (await cardsOf(id)).recall;
    await changeLevel(store(), id, 'recognize', retention, schedulers, later(1));
    let cards = await cardsOf(id);
    expect(cards.recall?.suspended).toBe(true);
    expect(cards.recognize?.suspended).toBe(false);

    await changeLevel(store(), id, 'master', retention, schedulers, later(2));
    cards = await cardsOf(id);
    expect(cards.recall?.suspended).toBe(false);
    expect(cards.recall?.fsrs).toEqual(before?.fsrs);
    expect((await item(id)).level).toBe('master');
  });

  it('keeps the memory target each card last used; only a new card gets the current one', async () => {
    const id = await capturedAndApproved('recognize');
    // The learner raised both targets after approval.
    const raised = { recognize: 0.88, master: 0.95 };
    await changeLevel(store(), id, 'master', raised, schedulers, later(1));
    await setTopics(store(), id, ['t1'], raised, schedulers, later(2));
    await archiveItem(store(), id, raised, schedulers, later(3));
    await restoreItem(store(), id, raised, schedulers, later(4));

    // Practice applies the new target to the recognize card at its next review.
    const cards = await cardsOf(id);
    expect(cards.recognize).toMatchObject({ suspended: false, retention: retention.recognize });
    expect(cards.recall).toMatchObject({ suspended: false, retention: raised.master });
  });

  it('sets topics on the stored item and its cards', async () => {
    const id = await capturedAndApproved('master');
    await storeTopics(store(), ['t1', 't2']);
    await setTopics(store(), id, ['t1', 't1', 't2'], retention, schedulers, NOW);
    const cards = await cardsOf(id);
    expect((await item(id)).topicIds).toEqual(['t1', 't2']);
    expect(cards.recognize?.topicIds).toEqual(['t1', 't2']);
    expect(cards.recall?.topicIds).toEqual(['t1', 't2']);
  });

  it('sets topics on an archived item’s cards too, which stay suspended', async () => {
    const id = await capturedAndApproved('master');
    await archiveItem(store(), id, retention, schedulers, later(1));
    await storeTopics(store(), ['t1']);
    await setTopics(store(), id, ['t1'], retention, schedulers, later(2));
    const cards = Object.values(await cardsOf(id));
    expect(cards.map((card) => [card.topicIds, card.suspended])).toEqual([
      [['t1'], true],
      [['t1'], true],
    ]);
  });

  it('replaces approved content, but only with content of the item’s kind', async () => {
    const id = await capturedAndApproved();
    const edited = { ...vocabContent(), examples: ['I regard it as done.'] } as VocabContent;
    await updateContent(store(), id, { kind: 'vocab', content: edited }, later(1));
    expect((await item(id)).content).toMatchObject({ examples: ['I regard it as done.'] });

    const grammar = { kind: 'grammar' as const, content: grammarContent() as GrammarContent };
    await expect(updateContent(store(), id, grammar, later(2))).rejects.toThrow('different kind');
    expect(await item(id)).toMatchObject({ kind: 'vocab', content: { term: 'regard' } });
  });

  it('returns the content it replaced, which Undo stores again, archived or not', async () => {
    const id = await capturedAndApproved();
    const before = await item(id);
    const cards = await cardsOf(id);
    const edited = { ...vocabContent(), term: 'regards' } as VocabContent;

    const replaced = await updateContent(store(), id, { kind: 'vocab', content: edited }, later(1));

    expect(replaced).toEqual({ kind: 'vocab', content: before.content });
    expect(await item(id)).toMatchObject({
      status: 'active',
      content: { term: 'regards' },
      updatedAt: later(1),
    });
    // Nothing on the cards comes from the content.
    expect(await cardsOf(id)).toEqual(cards);

    await archiveItem(store(), id, retention, schedulers, later(2));
    await updateContent(store(), id, replaced as NonNullable<typeof replaced>, later(3));
    expect(await item(id)).toMatchObject({ status: 'archived', content: before.content });
  });

  it('puts no content on an item that was never approved', async () => {
    const id = await captureItem(store(), { text: 'regard', source: 'text', kind: 'vocab' }, NOW);
    const content = { kind: 'vocab' as const, content: vocabContent() as VocabContent };
    await expect(updateContent(store(), id, content, later(1))).rejects.toThrow('never approved');
    await discardItem(store(), id, later(2));
    await expect(updateContent(store(), id, content, later(3))).rejects.toThrow('never approved');
    expect(await item(id)).toMatchObject({
      status: 'archived',
      content: null,
      updatedAt: later(2),
    });
  });
});

describe('split', () => {
  const PARTS = ['What is a serving engine?', 'What is batching?', 'What is a KV cache?'];

  it('replaces a question with one Inbox question per part, in its place and in order', async () => {
    const older = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
    const context = { sentence: 'From the talk.', source: 'https://ex.com/llm' };
    const question = await captureItem(
      store(),
      { text: 'Explain LLM serving', source: 'voice', context, kind: 'question' },
      later(1),
    );
    const newer = await captureItem(store(), { text: 'put off', source: 'text' }, later(2));
    // An Inbox item rarely has topics yet; when it does, its parts keep them.
    await env().withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `users/alice/items/${question}`), { topicIds: ['t1'] });
    });

    const ids = await splitItem(store(), question, PARTS, 0, later(3));

    expect(await storedItem(store(), question)).toBeNull();
    const inbox = await nextValue(inboxStream(store()), (items) => items.length === 5);
    expect(inbox.map((entry) => entry.id)).toEqual([older, ...ids, newer]);
    expect(inbox.slice(1, 4)).toEqual(
      PARTS.map((text) =>
        expect.objectContaining({
          kind: 'question',
          text,
          source: 'voice',
          context,
          topicIds: ['t1'],
          status: 'inbox',
          draft: expect.objectContaining({ state: 'pending', revision: 0 }),
          // Siblings, in the question's group: practice never shows two parts in one session.
          parentId: null,
          siblingKey: question,
          updatedAt: later(3),
        }),
      ),
    );
  });

  it('fits the most parts a draft proposes between two lines of one paste', async () => {
    const [question, next] = await captureMany(store(), ['Explain LLM serving', 'regard'], NOW);
    const parts = Array.from({ length: LIST_LIMITS.split.max }, (_, n) => `Question ${n}?`);
    const ids = await splitItem(store(), question as string, parts, 0, later(1));

    const inbox = await nextValue(inboxStream(store()), (items) => items.length > parts.length);
    expect(inbox.map((entry) => entry.id)).toEqual([...ids, next]);
  });

  it('keeps a part split again in the group of the parts it came from', async () => {
    const question = await captureItem(
      store(),
      { text: 'Explain LLM serving', source: 'text' },
      NOW,
    );
    const [first] = await splitItem(store(), question, PARTS, 0, later(1));
    const again = await splitItem(
      store(),
      first as string,
      ['What is a GPU?', 'What is vLLM?'],
      0,
      later(2),
    );
    for (const id of again) expect((await item(id)).siblingKey).toBe(question);
  });

  it('keeps the parts in the sibling group the question belonged to', async () => {
    const parent = await capturedAndApproved();
    const question = newItemId(store());
    const group = { id: parent, siblingKey: parent };
    await captureRelated(store(), group, [{ id: question, term: 'Why regard?' }], NOW);
    const ids = await splitItem(store(), question, PARTS.slice(0, 2), 0, later(1));
    for (const id of ids) {
      expect(await item(id)).toMatchObject({ parentId: parent, siblingKey: parent });
    }
  });

  it('refuses a draft restarted since the learner saw it, and an item no longer in the Inbox', async () => {
    const id = await captureItem(store(), { text: 'Explain LLM serving', source: 'text' }, NOW);
    await redraft(store(), id, later(1));
    await expect(splitItem(store(), id, PARTS, 0, later(2))).rejects.toThrow(DraftChangedError);
    expect((await item(id)).text).toBe('Explain LLM serving');
    expect(await nextValue(inboxStream(store()))).toHaveLength(1);

    const kept = await capturedAndApproved();
    await expect(splitItem(store(), kept, PARTS, 0, later(2))).rejects.toThrow(NotInInboxError);
  });

  it('refuses an empty part, or more parts than a draft proposes, before writing anything', async () => {
    const id = await captureItem(store(), { text: 'Explain LLM serving', source: 'text' }, NOW);
    await expect(splitItem(store(), id, ['What is batching?', ' '], 0, later(1))).rejects.toEqual(
      new CaptureError('empty'),
    );
    const seven = Array.from({ length: LIST_LIMITS.split.max + 1 }, (_, n) => `Question ${n}?`);
    await expect(splitItem(store(), id, seven, 0, later(1))).rejects.toThrow(
      'A split has too many parts.',
    );
    expect(await nextValue(inboxStream(store()))).toMatchObject([{ id, status: 'inbox' }]);
  });
});

describe('archive and restore', () => {
  it('suspends every card while archived, and leaves nothing to practise', async () => {
    const id = await capturedAndApproved('master');
    await archiveItem(store(), id, retention, schedulers, later(1));
    expect(Object.values(await cardsOf(id)).map((card) => card.suspended)).toEqual([true, true]);
    expect(await nextValue(newCardsStream(store()))).toEqual([]);

    await restoreItem(store(), id, retention, schedulers, later(2));
    expect(Object.values(await cardsOf(id)).map((card) => card.suspended)).toEqual([false, false]);
    expect((await item(id)).status).toBe('active');
  });

  it('returns a discarded Inbox item to the Inbox', async () => {
    const id = await captureItem(store(), { text: 'x', source: 'text' }, NOW);
    await discardItem(store(), id, NOW);
    expect((await item(id)).status).toBe('archived');
    await restoreItem(store(), id, retention, schedulers, NOW);
    expect((await item(id)).status).toBe('inbox');
  });

  it('restores as the stored item says: approved since it was discarded', async () => {
    const id = await captureItem(store(), { text: 'regard', source: 'text' }, NOW);
    await discardItem(store(), id, NOW);
    await restoreItem(store(), id, retention, schedulers, later(1));
    await approveItem(store(), id, approved('recognize'), retention, schedulers, later(2));
    await archiveItem(store(), id, retention, schedulers, later(3));

    await restoreItem(store(), id, retention, schedulers, later(4));
    expect((await item(id)).status).toBe('active');
    expect((await cardsOf(id)).recognize?.suspended).toBe(false);
  });

  it('restores an item whose card no longer passes its schema, and keeps that card', async () => {
    const id = await capturedAndApproved('recognize');
    await archiveItem(store(), id, retention, schedulers, later(1));
    const path = `users/alice/cards/${id}-recognize`;
    // Damage the card in a way the rules accept but the client's schema does not.
    await env().withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), path), { 'fsrs.stability': Number.POSITIVE_INFINITY });
    });

    await restoreItem(store(), id, retention, schedulers, later(2));
    expect((await item(id)).status).toBe('active');
    const card = (await getDocFromServer(doc(store().db, path))).data();
    expect(card?.suspended).toBe(false);
    expect(card?.createdAt.toDate()).toEqual(NOW);
  });
});

describe('reading stored items', () => {
  it('shows an item whose content no longer matches its schema, without content', async () => {
    const path = `users/alice/items/old`;
    await env().withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), path), activeItem({ content: { term: '' } }));
    });
    expect(await item('old')).toMatchObject({ status: 'active', kind: 'vocab', content: null });
  });

  it('shows an item and a card with damaged topic ids, without those ids', async () => {
    const damaged = ['', 7, null, 't1'];
    await env().withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users/alice/items/old'), inboxItem({ topicIds: damaged }));
      await setDoc(
        doc(ctx.firestore(), 'users/alice/cards/old-recognize'),
        card({ itemId: 'old', topicIds: damaged }),
      );
    });
    expect((await item('old')).topicIds).toEqual(['t1']);
    expect((await cardsOf('old')).recognize?.topicIds).toEqual(['t1']);
  });

  it.each([
    ['drafting it again', (id: string) => redraft(store(), id, later(1))],
    ['claiming its draft', (id: string) => claimDraft(store(), id, 'phone', () => later(1))],
  ])('drops a damaged topic id when %s, so the rules accept the write', async (_, change) => {
    await env().withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), 'users/alice/items/old'),
        inboxItem({ topicIds: ['', 't1'] }),
      );
    });
    await change('old');
    const raw = (await getDocFromServer(doc(store().db, 'users/alice/items/old'))).data();
    expect(raw?.topicIds).toEqual(['t1']);
    expect(raw?.updatedAt.toDate()).toEqual(later(1));
  });

  it('reads stored timestamps as dates', async () => {
    const id = await captureItem(store(), { text: 'x', source: 'text' }, NOW);
    expect((await item(id)).createdAt).toEqual(NOW);
  });
});
