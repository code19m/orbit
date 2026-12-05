import { describe, expect, it } from 'vitest';
import type { Card } from '~/data/schemas';
import { card } from '~/test/cards';
import { cardState, inWords, nextDue } from './words';

// Local times: days count by the learner's calendar, whatever the time zone of the machine.
const NOON = new Date(2026, 11, 5, 12, 0);
const at = (day: number, hour = 12, minute = 0) => new Date(2026, 11, day, hour, minute);
const due = (date: Date, change: Partial<Card> = {}): Card => ({
  ...card('c', { due: date }),
  ...change,
});

describe('inWords', () => {
  it('counts minutes and hours within a day', () => {
    expect(inWords(new Date(NOON.getTime() + 10_000), NOON)).toBe('in 1 minute');
    expect(inWords(at(5, 12, 20), NOON)).toBe('in 20 minutes');
    expect(inWords(at(5, 12, 59), NOON)).toBe('in 59 minutes');
    expect(inWords(at(5, 13), NOON)).toBe('in 1 hour');
    expect(inWords(at(5, 23, 59), NOON)).toBe('in 11 hours');
    expect(inWords(at(6, 11, 59), NOON)).toBe('in 23 hours');
  });

  it('counts calendar days from a day ahead', () => {
    expect(inWords(at(6, 12), NOON)).toBe('tomorrow');
    expect(inWords(at(6, 23), NOON)).toBe('tomorrow');
    expect(inWords(at(7, 0, 30), NOON)).toBe('in 2 days');
    expect(inWords(at(10), NOON)).toBe('in 5 days');
    expect(inWords(new Date(2027, 0, 3, 12), NOON)).toBe('in 29 days');
  });

  it('counts months, then years', () => {
    expect(inWords(new Date(2027, 0, 4, 12), NOON)).toBe('in 1 month');
    expect(inWords(new Date(2027, 2, 5, 12), NOON)).toBe('in 3 months');
    expect(inWords(new Date(2027, 10, 4, 12), NOON)).toBe('in 11 months');
    expect(inWords(new Date(2027, 10, 25, 12), NOON)).toBe('in 1 year');
    expect(inWords(new Date(2027, 11, 5, 12), NOON)).toBe('in 1 year');
    expect(inWords(new Date(2029, 11, 5, 12), NOON)).toBe('in 3 years');
  });
});

describe('nextDue', () => {
  it('names the soonest card in practice', () => {
    expect(nextDue([due(at(10)), due(at(7))], NOON)).toBe('Due in 2 days');
    expect(nextDue([due(at(10)), due(at(7), { suspended: true })], NOON)).toBe('Due in 5 days');
    expect(nextDue([due(at(5, 11))], NOON)).toBe('Due now');
    expect(nextDue([due(NOON)], NOON)).toBe('Due now');
  });

  it('says New while no card was practised, and nothing without cards in practice', () => {
    expect(nextDue([{ ...card('c', { fresh: true }) }], NOON)).toBe('New');
    expect(nextDue([{ ...card('c', { fresh: true }) }, due(at(8))], NOON)).toBe('Due in 3 days');
    expect(nextDue([due(at(8), { suspended: true })], NOON)).toBeNull();
    expect(nextDue([], NOON)).toBeNull();
  });
});

describe('cardState', () => {
  it('says when a card in practice is next reviewed', () => {
    expect(cardState(due(at(17)), false, NOON)).toBe('Next review in 12 days');
    expect(cardState(due(at(5, 9)), false, NOON)).toBe('Due now');
    expect(cardState({ ...card('c', { fresh: true }) }, false, NOON)).toBe(
      'New, not practised yet',
    );
    const learning = due(at(5, 12, 10));
    expect(cardState({ ...learning, fsrs: { ...learning.fsrs, state: 1 } }, false, NOON)).toBe(
      'Learning',
    );
    expect(cardState({ ...learning, fsrs: { ...learning.fsrs, state: 3 } }, false, NOON)).toBe(
      'Learning',
    );
  });

  it('says why a card is paused', () => {
    expect(cardState(due(at(17), { suspended: true }), true, NOON)).toBe('Paused while archived');
    expect(cardState(due(at(17), { suspended: true }), false, NOON)).toBe(
      'Paused at the Recognize level',
    );
  });
});
