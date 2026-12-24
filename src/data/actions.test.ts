import { describe, expect, it } from 'vitest';
import { type Action, lanesOf, parseEntry } from './actions';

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

describe('lanesOf', () => {
  const share = (a: Action, b: Action) => lanesOf(a).some((lane) => lanesOf(b).includes(lane));
  const discard = (itemId: string): Action => ({ kind: 'discard', itemId, title: '' });
  const undo = (itemId: string): Action => ({ kind: 'uncapture', itemId });
  const approve = (itemId: string) => ({ kind: 'approve', itemId }) as Action;
  const related = (id: string) => ({ kind: 'related', parent: { id } }) as Action;
  const grade = (id: string) => ({ kind: 'grade', review: { card: { id } } }) as Action;

  it('keeps the actions on one item or card in order, and lets the others run', () => {
    expect(share(discard('a'), undo('a'))).toBe(true);
    expect(share(discard('a'), undo('b'))).toBe(false);
    expect(share(approve('a'), related('a'))).toBe(true);
    expect(share(grade('a'), grade('a'))).toBe(true);
    expect(share(grade('a'), grade('b'))).toBe(false);
  });

  it('keeps approvals in order: two can name the same new topic, which only the first makes', () => {
    expect(share(approve('a'), approve('b'))).toBe(true);
    expect(share(approve('a'), discard('b'))).toBe(false);
  });
});
