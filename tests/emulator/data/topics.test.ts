import { disableNetwork, doc, enableNetwork, setDoc } from 'firebase/firestore';
import { describe, expect, it } from 'vitest';
import { PartialSaveError } from '~/data/batch';
import {
  addTopic,
  countTopicItems,
  deleteTopic,
  hasWordWithoutTopic,
  moveToTopicList,
  oldTopicsStream,
  renameTopic,
  TopicDeletedError,
  topicsStream,
  UnfinishedDeleteError,
} from '~/data/topics';
import { LIMITS } from '~/domain/model';
import { ENGLISH, listedTopicId } from '~/domain/topics';
import { activeItem, card, inboxItem, NOW, topic } from '../fixtures';
import { nextValue, storedField, storedTopicIds, useStore } from './store';

const { store, seed } = useStore();
const stored = (path: string, field: string) => storedField(store(), path, field);
const topicList = () => nextValue(topicsStream(store()));

/** Topics as the learner's list stores them, and as an earlier version of the app did. */
const LLMS = listedTopicId('llms');
const WORK = listedTopicId('work');
const OLD = 'Zk3vQ0';

type Doc = Record<string, unknown>;
/** An item of each kind with these topics, and its cards. */
const tagged = (itemId: string, kind: string, topicIds: unknown[], change: Doc = {}) => {
  const templates = kind === 'question' ? ['answer'] : ['recall', 'recognize'];
  const cards = kind === 'grammar' ? ['apply'] : templates;
  return Object.fromEntries([
    [`items/${itemId}`, activeItem({ siblingKey: itemId, kind, topicIds, ...change })],
    ...cards.map((template) => [
      `cards/${itemId}-${template}`,
      card({ itemId, template, kind, siblingKey: itemId, topicIds }),
    ]),
  ]);
};

describe('the topic list', () => {
  it('has English first, before it is stored, then the learner’s own by name', async () => {
    expect(await topicList()).toEqual([ENGLISH]);

    await seed({
      [`topics/${WORK}`]: topic({ name: 'Work' }),
      [`topics/${LLMS}`]: topic({ name: 'LLMs' }),
      // English keeps its name, and a topic an earlier version made is not on the list.
      [`topics/${ENGLISH.id}`]: topic({ name: 'Zulu' }),
      [`topics/${OLD}`]: topic({ name: 'Phrasal verbs' }),
    });
    expect(await topicList()).toEqual([
      ENGLISH,
      { id: LLMS, name: 'LLMs' },
      { id: WORK, name: 'Work' },
    ]);
  });

  it('gets a new topic with a tidy name, and none without a name', async () => {
    await addTopic(store(), '  Large   language models ', NOW);
    await expect(addTopic(store(), ' \n ', NOW)).rejects.toThrow('A topic needs a name.');

    expect((await topicList()).map(({ name }) => name)).toEqual([
      ENGLISH.name,
      'Large language models',
    ]);
  });

  it('renames a topic with a tidy name, and never to a blank one', async () => {
    await seed({ [`topics/${LLMS}`]: topic() });
    await renameTopic(store(), LLMS, '  Large   language models ');
    expect(await stored(`topics/${LLMS}`, 'name')).toBe('Large language models');

    await expect(renameTopic(store(), LLMS, ' \n ')).rejects.toThrow('A topic needs a name.');
    expect(await stored(`topics/${LLMS}`, 'name')).toBe('Large language models');
  });

  it('cuts a long topic name without splitting a character', async () => {
    await addTopic(store(), `${'a'.repeat(LIMITS.topicName - 1)}🙂`, NOW);
    expect((await topicList())[1]?.name).toBe('a'.repeat(LIMITS.topicName - 1));
  });

  it('renames only a topic that still exists, and creates none', async () => {
    await expect(renameTopic(store(), WORK, 'Travel')).rejects.toBeInstanceOf(TopicDeletedError);
    expect(await storedTopicIds(store())).toEqual([]);
  });
});

describe('deleting a topic', () => {
  it('removes it from every item and card that has it, and says how far it is', async () => {
    await seed({
      [`topics/${LLMS}`]: topic(),
      [`topics/${WORK}`]: topic({ name: 'Work' }),
      ...tagged('q', 'question', [LLMS, WORK]),
    });
    expect(await countTopicItems(store(), LLMS)).toBe(1);

    const progress: [number, number][] = [];
    await deleteTopic(store(), LLMS, (done, total) => progress.push([done, total]));

    expect(progress).toEqual([
      [0, 1],
      [1, 1],
    ]);
    expect(await stored('items/q', 'topicIds')).toEqual([WORK]);
    expect(await stored('cards/q-answer', 'topicIds')).toEqual([WORK]);
    expect(await countTopicItems(store(), LLMS)).toBe(0);
    expect(await storedTopicIds(store())).toEqual([WORK]);
  });

  it('removes the topic from an item that got it while the delete ran', async () => {
    await seed({
      [`topics/${LLMS}`]: topic(),
      'items/a': activeItem({ siblingKey: 'a', topicIds: [LLMS] }),
    });
    // Once the delete has read the tagged items, an item gets the topic, as an approval on
    // another device that read the topic before the delete would give it. One client's writes
    // are stored in order, so this one lands before the delete's own.
    let late: Promise<void> | undefined;
    await deleteTopic(store(), LLMS, (done) => {
      if (done > 0 || late) return;
      late = setDoc(
        doc(store().db, 'users/alice/items/b'),
        inboxItem({ siblingKey: 'b', topicIds: [LLMS, WORK] }),
      );
    });
    await late;

    expect(await stored('items/a', 'topicIds')).toEqual([]);
    expect(await stored('items/b', 'topicIds')).toEqual([WORK]);
    expect(await storedTopicIds(store())).toEqual([]);
  });

  it('reads the tagged items from the server, so without a connection it changes nothing', async () => {
    await seed({
      [`topics/${LLMS}`]: topic(),
      'items/a': activeItem({ siblingKey: 'a', topicIds: [LLMS] }),
    });
    await disableNetwork(store().db);
    try {
      await expect(deleteTopic(store(), LLMS)).rejects.toMatchObject({ code: 'unavailable' });
    } finally {
      await enableNetwork(store().db);
    }
    expect(await stored('items/a', 'topicIds')).toEqual([LLMS]);
    expect(await storedTopicIds(store())).toEqual([LLMS]);
  });

  it('changes an item and its cards in the same batch, so a failure leaves them in step', async () => {
    // Eight Master words are 24 writes, two batches. A damaged card in the second batch makes
    // the rules refuse that batch.
    const docs: Record<string, Doc> = { [`topics/${LLMS}`]: topic() };
    for (let n = 1; n <= 8; n++) {
      Object.assign(docs, tagged(`i${n}`, 'vocab', [LLMS], { level: 'master' }));
    }
    Object.assign(docs['cards/i8-recall'] as Doc, { retention: 0.5 });
    await seed(docs);

    const progress: [number, number][] = [];
    const deleting = deleteTopic(store(), LLMS, (done, total) => progress.push([done, total]));
    await expect(deleting).rejects.toBeInstanceOf(UnfinishedDeleteError);
    await expect(deleting).rejects.toHaveProperty('cause', expect.any(PartialSaveError));
    // The first batch holds five whole items (15 writes); the second one is refused.
    expect(progress).toEqual([
      [0, 8],
      [5, 8],
    ]);
    expect(await countTopicItems(store(), LLMS)).toBe(3);
    for (let n = 1; n <= 8; n++) {
      const item = await stored(`items/i${n}`, 'topicIds');
      const cards = [
        await stored(`cards/i${n}-recall`, 'topicIds'),
        await stored(`cards/i${n}-recognize`, 'topicIds'),
      ];
      expect(cards, `item i${n}`).toEqual([item, item]);
    }
    // The topic stays until every item and card has lost it, so deleting again finishes.
    expect(await storedTopicIds(store())).toEqual([LLMS]);
  });
});

describe('the move from topics of earlier versions', () => {
  const found = () => nextValue(oldTopicsStream(store()));

  it('is needed until English is stored and no old topic is', async () => {
    expect(await found()).toBe(true);
    await seed({ [`topics/${ENGLISH.id}`]: topic(), [`topics/${LLMS}`]: topic() });
    expect(await found()).toBe(false);
    await seed({ [`topics/${OLD}`]: topic() });
    expect(await found()).toBe(true);
  });

  it('finds a word that an earlier version approved without a topic, and nothing else', async () => {
    await seed({
      [`topics/${ENGLISH.id}`]: topic(),
      ...tagged('word', 'vocab', [ENGLISH.id]),
      // A question can have no topic, and so can what was never approved.
      ...tagged('question', 'question', []),
      'items/waiting': inboxItem({ siblingKey: 'waiting', kind: 'vocab' }),
      'items/discarded': inboxItem({
        siblingKey: 'discarded',
        kind: 'vocab',
        status: 'archived',
        archivedAt: NOW,
      }),
    });
    expect(await hasWordWithoutTopic(store())).toBe(false);

    for (const kind of ['vocab', 'grammar']) {
      await seed(tagged('late', kind, []));
      expect(await hasWordWithoutTopic(store()), kind).toBe(true);
      await moveToTopicList(store(), NOW);
      expect(await stored('items/late', 'topicIds'), kind).toEqual([ENGLISH.id]);
      expect(await hasWordWithoutTopic(store()), kind).toBe(false);
    }
  });

  it('gives words and grammar English alone, and takes the old topics off everything else', async () => {
    const OLD_ENGLISH = 'Rt7pLw';
    await seed({
      [`topics/${OLD}`]: topic({ name: 'Phrasal verbs' }),
      [`topics/${OLD_ENGLISH}`]: topic({ name: ' english' }),
      [`topics/${LLMS}`]: topic(),
      ...tagged('word', 'vocab', [OLD, LLMS]),
      ...tagged('plain', 'vocab', []),
      ...tagged('archived', 'vocab', [OLD], { status: 'archived' }),
      ...tagged('rule', 'grammar', [OLD_ENGLISH]),
      ...tagged('question', 'question', [OLD, LLMS]),
      // An id that is not a topic any more, and a damaged one.
      ...tagged('left', 'question', ['gone', '']),
      ...tagged('about', 'question', [OLD_ENGLISH]),
      // Never approved: a word gets English when it is.
      'items/waiting': inboxItem({ siblingKey: 'waiting', kind: 'vocab', topicIds: [OLD] }),
    });

    await moveToTopicList(store(), NOW);

    const expected = {
      word: [ENGLISH.id],
      plain: [ENGLISH.id],
      archived: [ENGLISH.id],
      rule: [ENGLISH.id],
      question: [LLMS],
      left: [],
      about: [ENGLISH.id],
      waiting: [],
    };
    for (const [id, topicIds] of Object.entries(expected)) {
      expect(await stored(`items/${id}`, 'topicIds'), id).toEqual(topicIds);
    }
    for (const card of ['word-recall', 'word-recognize', 'plain-recognize', 'archived-recall']) {
      expect(await stored(`cards/${card}`, 'topicIds'), card).toEqual([ENGLISH.id]);
    }
    expect(await stored('cards/rule-apply', 'topicIds')).toEqual([ENGLISH.id]);
    expect(await stored('cards/question-answer', 'topicIds')).toEqual([LLMS]);
    expect(await stored('cards/about-answer', 'topicIds')).toEqual([ENGLISH.id]);
    expect(await storedTopicIds(store())).toEqual([ENGLISH.id, LLMS].sort());
    expect(await found()).toBe(false);

    // Again, as after an old version of the app made a topic on another device.
    await moveToTopicList(store(), NOW);
    expect(await stored('items/question', 'topicIds')).toEqual([LLMS]);
    expect(await storedTopicIds(store())).toEqual([ENGLISH.id, LLMS].sort());
  });

  it('starts again and finishes after it was cut short', async () => {
    const words = Array.from({ length: 8 }, (_, n) => `w${n}`);
    const docs: Record<string, Doc> = { [`topics/${OLD}`]: topic() };
    for (const id of words) Object.assign(docs, tagged(id, 'vocab', [OLD]));
    // The rules refuse the batch with a damaged card, which comes after a batch they accept.
    Object.assign(docs['cards/w7-recall'] as Doc, { retention: 0.5 });
    await seed(docs);

    await expect(moveToTopicList(store(), NOW)).rejects.toBeInstanceOf(PartialSaveError);
    expect(await stored('items/w0', 'topicIds')).toEqual([ENGLISH.id]);
    expect(await stored('items/w7', 'topicIds')).toEqual([OLD]);
    expect(await found()).toBe(true);

    await seed({ 'cards/w7-recall': { ...docs['cards/w7-recall'], retention: 0.92 } });
    await moveToTopicList(store(), NOW);
    for (const id of words) expect(await stored(`items/${id}`, 'topicIds')).toEqual([ENGLISH.id]);
    expect(await storedTopicIds(store())).toEqual([ENGLISH.id]);
  });
});
