import { describe, expect, it } from 'vitest';
import { type Action, laneOf, parseEntry } from './actions';

const entry = (action: object) => ({ id: 'e1', at: new Date('2026-12-24T09:00:00Z'), action });

describe('parseEntry', () => {
  it('reads an action this device kept', () => {
    const kept = entry({ kind: 'discard', itemId: 'a', title: 'regard' });
    expect(parseEntry(kept)).toEqual(kept);
  });

  it('leaves out what this version of Orbit does not know, or what is damaged', () => {
    expect(parseEntry(entry({ kind: 'archive', itemId: 'a' }))).toBeNull();
    expect(parseEntry({ id: 'e1', action: { kind: 'discard' } })).toBeNull();
    expect(parseEntry(undefined)).toBeNull();
  });
});

describe('laneOf', () => {
  it('is the item or the card an action changes, so what is done to one stays in order', () => {
    const lanes = [
      { kind: 'capture', itemId: 'a' },
      { kind: 'uncapture', itemId: 'a' },
      { kind: 'approve', itemId: 'a' },
      { kind: 'related', parent: { id: 'a' } },
      { kind: 'grade', review: { card: { id: 'a-recall', itemId: 'a' } } },
    ].map((action) => laneOf(action as Action));
    expect(lanes).toEqual(['a', 'a', 'a', 'a', 'a-recall']);
  });
});
