import { describe, expect, it } from 'vitest';
import { ITEM_KINDS } from './model';
import {
  ENGLISH,
  isListedTopic,
  listedTopicId,
  tidyTopicName,
  topicFilters,
  topicIdsFor,
  topicKey,
  topicNamed,
} from './topics';

/** "Café" as "e" plus a combining accent, as voice input or paste may bring it. */
const DECOMPOSED = 'Café';
const COMPOSED = 'Café';

describe('the topic list', () => {
  it('has English and the topics the learner added, not those an earlier version made', () => {
    expect(isListedTopic(ENGLISH.id)).toBe(true);
    expect(isListedTopic(listedTopicId('x7Kq'))).toBe(true);
    expect(isListedTopic('x7Kq')).toBe(false);
    // Each random id gives another topic.
    expect(listedTopicId('a')).not.toBe(listedTopicId('b'));
  });

  it('gives words and grammar English and nothing else, and a question what was chosen', () => {
    const chosen = [listedTopicId('a'), ENGLISH.id];
    const given = Object.fromEntries(ITEM_KINDS.map((kind) => [kind, topicIdsFor(kind, chosen)]));

    expect(given).toEqual({ vocab: [ENGLISH.id], grammar: [ENGLISH.id], question: chosen });
    expect(topicIdsFor('question', [])).toEqual([]);
  });

  it('is a filter only when there is more than one topic to choose between', () => {
    const other = { id: listedTopicId('a'), name: 'Databases' };

    expect(topicFilters([ENGLISH])).toEqual([]);
    expect(topicFilters([ENGLISH, other])).toEqual([ENGLISH, other]);
  });
});

describe('topic names', () => {
  it('stores one Unicode form, without extra spaces, and the apostrophe as typed', () => {
    expect(tidyTopicName(`  ${DECOMPOSED}   talk \n`)).toBe(`${COMPOSED} talk`);
    expect(tidyTopicName('O‘zbek tili')).toBe('O‘zbek tili');
  });

  it('treats names that differ only in case, spaces or Unicode form as one topic', () => {
    expect(topicKey(` ${DECOMPOSED}  Talk`)).toBe(topicKey(`${COMPOSED.toUpperCase()} talk`));
    expect(topicKey('Travel')).not.toBe(topicKey('Travels'));
  });

  it('treats names that differ only in their apostrophe as one topic', () => {
    expect(topicKey('O‘zbek')).toBe(topicKey("o'zbek"));
    expect(topicKey('Oʻzbek')).toBe(topicKey('O’ZBEK'));
    expect(topicKey('O＇zbek')).toBe(topicKey("o'zbek"));
  });

  it('finds a topic by a name written another way', () => {
    const topics = [{ name: 'Travel' }, { name: 'O‘zbek' }];
    expect(topicNamed(topics, "o'ZBEK ")).toBe(topics[1]);
    expect(topicNamed(topics, 'Travels')).toBeUndefined();
  });
});
