import { Loading } from 'solid-js';
import { describe, expect, it } from 'vitest';
import type { VocabContent } from '~/domain/content';
import type { CardContent } from '~/domain/edit';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { AppContext, type AppServices } from '~/features/context';
import { GRAMMAR, QUESTION, VOCAB } from '~/test/content';
import { renderTest } from '~/test/render';
import { Gloss } from './Gloss';

function gloss(card: CardContent, translationLanguages = DEFAULT_SETTINGS.translationLanguages) {
  const app = { settings: () => ({ ...DEFAULT_SETTINGS, translationLanguages }) } as AppServices;
  return renderTest(() => (
    <AppContext value={app}>
      <Loading>
        <Gloss card={card} />
      </Loading>
    </AppContext>
  )).container;
}

describe('Gloss', () => {
  const [sense] = VOCAB.senses;
  const untranslated: VocabContent = {
    ...VOCAB,
    senses: sense ? [{ ...sense, translations: {} }] : [],
  };

  it('shows a word’s translations in the learner’s order, each in its language', () => {
    const container = gloss({ kind: 'vocab', content: VOCAB }, ['ru', 'uz']);
    expect(container.textContent).toBe('дотошный · sinchkov');
    const languages = Array.from(container.querySelectorAll('[lang]'), (part) =>
      part.getAttribute('lang'),
    );
    expect(languages).toEqual(['ru', 'uz']);
  });

  it('shows the definition of a word without translations', () => {
    expect(gloss({ kind: 'vocab', content: untranslated }).textContent).toBe(sense?.definition);
  });

  it('shows a rule’s pattern and a question’s short answer', () => {
    expect(gloss({ kind: 'grammar', content: GRAMMAR }).textContent).toBe(GRAMMAR.pattern);
    expect(gloss({ kind: 'question', content: QUESTION }).textContent).toBe(QUESTION.summary);
  });
});
