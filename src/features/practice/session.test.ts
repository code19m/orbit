import { describe, expect, it } from 'vitest';
import type { Item } from '~/data/schemas';
import { card } from '~/test/cards';
import { GRAMMAR, VOCAB } from '~/test/content';
import { item } from '~/test/items';
import { turnFor } from './session';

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
