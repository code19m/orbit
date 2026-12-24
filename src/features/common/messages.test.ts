import { describe, expect, it } from 'vitest';
import { AiError } from '~/ai/client';
import { aiMessage, draftErrorMessage, quoted } from './messages';

describe('aiMessage', () => {
  it('explains each AI failure in words the learner can act on (screens.md §11)', () => {
    expect(aiMessage(new AiError('quota'))).toBe(
      'The AI has reached its limit for now. Try again in a few minutes.',
    );
    expect(aiMessage(new AiError('network'))).toBe(
      'Could not reach the AI. Check your connection.',
    );
  });

  it('treats an unknown error as a failed answer, never showing its text', () => {
    expect(aiMessage(new Error('AI: 500 internal (AI/fetch-error)'))).toBe(
      'The AI could not answer. Try again later.',
    );
  });
});

describe('draftErrorMessage', () => {
  it('reads the reason the draft worker stored, and falls back for anything else', () => {
    expect(draftErrorMessage('blocked')).toBe('The AI could not write this. Try different words.');
    expect(draftErrorMessage('toString')).toBe('The AI could not answer. Try again later.');
    expect(draftErrorMessage(null)).toBe('The AI could not answer. Try again later.');
  });
});

describe('quoted', () => {
  it('repeats the learner’s text in one line, cut when it is long', () => {
    expect(quoted('look after')).toBe('“look after”');
    expect(quoted('  look\n after ')).toBe('“look after”');
    expect(quoted('a'.repeat(40))).toBe(`“${'a'.repeat(40)}”`);
    expect(quoted(`${'a'.repeat(39)} bc`)).toBe(`“${'a'.repeat(39)}…”`);
  });
});
