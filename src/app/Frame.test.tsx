import { describe, expect, it } from 'vitest';
import { placeOf } from './Frame';

describe('placeOf', () => {
  it('titles each screen by its section, and detail screens go back to their list', () => {
    expect(placeOf('/')).toEqual({ title: 'Today', back: null });
    expect(placeOf('/inbox')).toEqual({ title: 'Inbox', back: null });
    expect(placeOf('/inbox/abc')).toEqual({ title: 'Inbox', back: '/inbox' });
    expect(placeOf('/library/abc')).toEqual({ title: 'Library', back: '/library' });
    expect(placeOf('/capture')).toEqual({ title: 'Capture', back: null });
    expect(placeOf('/nowhere')).toEqual({ title: 'Orbit', back: null });
  });
});
