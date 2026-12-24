import { describe, expect, it } from 'vitest';
import type { Item } from '~/data/schemas';
import { card } from '~/test/cards';
import { GRAMMAR, VOCAB } from '~/test/content';
import { item } from '~/test/items';
import { positionLabel, positionText, turnFor } from './session';

// The archived case, and the exercise for each strength, are part of the Practice screen's tests.
describe('turnFor', () => {
  it.each<[string, Item | undefined]>([
    ['its item is gone', undefined],
    [
      'its item is still in the inbox',
      item('a', { kind: 'vocab', content: VOCAB }, { status: 'inbox' }),
    ],
    [
      'its content cannot be read',
      { ...item('a', { kind: 'vocab', content: VOCAB }), content: null },
    ],
    ['its level cannot be read', item('a', { kind: 'vocab', content: VOCAB }, { level: null })],
    ['its item is of another kind', item('a', { kind: 'grammar', content: GRAMMAR })],
  ])('leaves a card out when %s', (_, entry) => {
    expect(turnFor(card('a'), entry)).toBeNull();
  });
});

describe('position in the session', () => {
  it.each([
    { done: 0, dueAhead: 12, label: 'Card 1 of 12', text: '1 of 12' },
    { done: 11, dueAhead: 1, label: 'Card 12 of 12', text: '12 of 12' },
    // The last due card is done: practice goes on without an end.
    { done: 12, dueAhead: 0, label: 'Card 13', text: 'Card 13' },
  ])('after $done cards with $dueAhead due ones left is "$label"', ({ label, text, ...at }) => {
    expect(positionLabel(at.done, at.dueAhead)).toBe(label);
    expect(positionText(at.done, at.dueAhead)).toBe(text);
  });
});
