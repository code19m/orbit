import { describe, expect, it } from 'vitest';
import { tidyTopicName, topicKey } from './topics';

/** "Café" as "e" plus a combining accent, as voice input or paste may bring it. */
const DECOMPOSED = 'Café';
const COMPOSED = 'Café';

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
});
