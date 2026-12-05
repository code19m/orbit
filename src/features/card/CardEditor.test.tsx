import { getByRole, screen, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { type Accessor, createSignal, flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
import type { AiClient } from '~/ai/client';
import type { VocabContent } from '~/domain/content';
import { blankCard, type CardContent } from '~/domain/edit';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { AppContext, type AppServices } from '~/features/context';
import { GRAMMAR, QUESTION, VOCAB } from '~/test/content';
import { renderTest } from '~/test/render';
import { failOnEffectFeedback, failOnStrictReads } from '~/test/strict-reads';
import { CardEditor, focusFirstIssue } from './CardEditor';

interface Options {
  languages?: string[];
  disabled?: boolean;
  issues?: Accessor<'all' | 'touched'>;
}

function setup(start: CardContent, options: Options = {}) {
  const app = {
    ai: {} as AiClient,
    online: () => true,
    settings: () => ({
      ...DEFAULT_SETTINGS,
      translationLanguages: options.languages ?? DEFAULT_SETTINGS.translationLanguages,
    }),
  } as unknown as AppServices;
  const [card, setCard] = createSignal(start);
  let root!: HTMLDivElement;
  renderTest(() => (
    <AppContext value={app}>
      <div ref={root}>
        <CardEditor
          card={card()}
          onChange={setCard}
          issues={options.issues?.()}
          disabled={options.disabled}
        />
      </div>
    </AppContext>
  ));
  const field = (name: string, within: HTMLElement = document.body) =>
    getByRole(within, 'textbox', { name }) as HTMLInputElement | HTMLTextAreaElement;
  // Related words have a "Word or phrase" field too: the card's own is the first.
  const term = () =>
    screen.getAllByRole('textbox', { name: 'Word or phrase' })[0] as HTMLInputElement;
  return { card, field, term, root: () => root };
}

const vocabOf = (card: CardContent) => card.content as VocabContent;
const SENSE = VOCAB.senses[0] as VocabContent['senses'][number];

describe('CardEditor', () => {
  // A field's message is named on the field in the same update that shows it.
  failOnEffectFeedback();

  it('shows every part of a word as a field, and passes on each edit as the whole card', async () => {
    const { card, field, term } = setup({ kind: 'vocab', content: VOCAB });

    expect(term().value).toBe('meticulous');
    // The title is a field, so sections follow the heading above the editor.
    expect(screen.getByRole('heading', { level: 3, name: 'Meanings' })).toBeTruthy();
    expect(field('Register').value).toBe('formal');
    expect(field('American pronunciation').value).toBe(VOCAB.ipa.us);
    expect(field('Meaning in simple English').value).toBe(VOCAB.senses[0]?.definition);
    expect(field('Example 1').value).toBe(VOCAB.examples[0]);
    expect(field('Mistake 1').value).toBe(VOCAB.mistakes[0]);
    const related = screen.getByRole('group', { name: 'Related word 1' });
    expect(field('Word or phrase', related).value).toBe('meticulously');
    expect(field('Note', related).value).toBe('adverb');

    await userEvent.type(term(), 'ly');
    await userEvent.click(screen.getByRole('button', { name: 'Add an example' }));

    expect(vocabOf(card())).toMatchObject({
      term: 'meticulously',
      examples: [VOCAB.examples[0], ''],
      senses: VOCAB.senses,
    });
    expect(document.activeElement).toBe(field('Example 2'));
  });

  it('shows the learner’s languages first, in their order, and any other the card has', async () => {
    const { card, field } = setup(
      {
        kind: 'vocab',
        content: {
          ...VOCAB,
          senses: [{ ...SENSE, translations: { de: { text: 'akribisch' } } }],
        },
      },
      { languages: ['uz', 'ru'] },
    );
    const languages = screen.getAllByRole('textbox', { name: /^(Uzbek|Russian|German)$/ });
    expect(languages).toEqual([field('Uzbek'), field('Russian'), field('German')]);

    // A language the card lacks is added by writing it.
    await userEvent.type(field('Uzbek'), 'sinchkov');
    expect(vocabOf(card()).senses[0]?.translations).toEqual({
      de: { text: 'akribisch' },
      uz: { text: 'sinchkov' },
    });
  });

  it('says what to change at the field, quietly, and takes the learner to the first one', async () => {
    const { field, term, root } = setup({ kind: 'vocab', content: VOCAB });

    await userEvent.clear(term());
    await userEvent.clear(field('Example 1'));

    expect(term().getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Write the word or phrase.')).toBeTruthy();
    expect(screen.getByText('Write at least one example.')).toBeTruthy();
    // Checked as typed, so not read out mid-word: the field says it when it has focus.
    expect(screen.queryByRole('alert')).toBeNull();

    (document.activeElement as HTMLElement).blur();
    expect(focusFirstIssue(root())).toBe(true);
    expect(document.activeElement).toBe(term());
  });

  it('opens the practice sentences by itself while one needs a change', async () => {
    const { field } = setup({ kind: 'vocab', content: VOCAB });
    const trigger = screen.getByRole('button', { name: 'Practice sentences (1)' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    await userEvent.click(trigger);
    await userEvent.clear(field('Sentence'));
    await userEvent.type(field('Sentence'), 'He tests everything.');
    await userEvent.click(trigger);

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Write ___ once, where the answer goes.')).toBeTruthy();
  });

  it('shows a message about a whole list, and can take focus to it', () => {
    const translations = {
      uz: { text: 'a' },
      ru: { text: 'b' },
      de: { text: 'c' },
      fr: { text: 'd' },
    };
    const sense = { ...SENSE, translations };
    const { root } = setup({ kind: 'vocab', content: { ...VOCAB, senses: [sense] } });

    const message = screen.getByText('Keep at most 3 languages.');
    expect(focusFirstIssue(root())).toBe(true);
    expect(document.activeElement).toBe(message);
  });

  it('edits a grammar card: rule, pattern and each language', async () => {
    const { card, field } = setup({ kind: 'grammar', content: GRAMMAR });

    expect(field('Title').value).toBe(GRAMMAR.title);
    expect(field('Pattern').value).toBe(GRAMMAR.pattern);
    expect(field('Uzbek').value).toBe(GRAMMAR.translations.uz);

    await userEvent.type(field('Russian'), 'Третье условное');
    expect(card().content).toMatchObject({
      translations: { uz: GRAMMAR.translations.uz, ru: 'Третье условное' },
    });

    await userEvent.click(screen.getByRole('button', { name: 'Practice prompts (1)' }));
    expect(field('Why it is right').value).toBe(GRAMMAR.prompts[0]?.explanation);
  });

  it('edits a question, and its example can be shown as code or not', async () => {
    const { card, field } = setup({ kind: 'question', content: QUESTION });

    expect(field('Question').value).toBe(QUESTION.question);
    expect(field('Short answer').value).toBe(QUESTION.summary);
    expect(field('Key point 2').value).toBe(QUESTION.keyPoints[1]);

    await userEvent.click(screen.getByRole('switch', { name: /Show as code/ }));
    expect(card().content).toMatchObject({
      example: { text: QUESTION.example?.text, code: false },
    });
  });

  it('turns every field and control off while disabled', () => {
    setup({ kind: 'question', content: QUESTION }, { disabled: true });
    for (const element of screen.getAllByRole('textbox')) {
      expect((element as HTMLTextAreaElement).disabled).toBe(true);
    }
    const keyPoints = screen.getByRole('list', { name: 'Key points' });
    for (const button of within(keyPoints).getAllByRole('button')) {
      expect((button as HTMLButtonElement).disabled).toBe(true);
    }
    expect((screen.getByRole('switch') as HTMLInputElement).disabled).toBe(true);
  });
});

describe('CardEditor: a new card', () => {
  failOnStrictReads();
  failOnEffectFeedback();

  it('says what a field needs only once the learner changed or left it', async () => {
    const { field, root } = setup(blankCard('question', 'Why?'), { issues: () => 'touched' });
    const summary = field('Short answer');

    // Nothing is written yet, so nothing is marked.
    expect(screen.queryByText('Write a short answer.')).toBeNull();
    expect(summary.getAttribute('aria-invalid')).not.toBe('true');
    expect(focusFirstIssue(root())).toBe(false);

    // Left empty.
    await userEvent.click(summary);
    await userEvent.tab();
    expect(screen.getByText('Write a short answer.')).toBeTruthy();
    expect(summary.getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByText('Write at least one key point.')).toBeNull();

    // Changed, here written and cleared again.
    await userEvent.type(field('Key point 1'), 'x');
    await userEvent.clear(field('Key point 1'));
    expect(screen.getByText('Write at least one key point.')).toBeTruthy();
  });

  it('shows every message when asked, opening the practice sentences to show theirs', () => {
    const [issues, setIssues] = createSignal<'all' | 'touched'>('touched');
    const { field, root } = setup(blankCard('vocab', 'meticulous'), { issues });
    const practice = screen.getByRole('button', { name: 'Practice sentences (1)' });
    expect(screen.queryByText('Write what it means.')).toBeNull();
    expect(practice.getAttribute('aria-expanded')).toBe('false');

    setIssues('all');
    flush();
    expect(screen.getByText('Write what it means.')).toBeTruthy();
    expect(screen.getByText('Write at least one example.')).toBeTruthy();
    expect(practice.getAttribute('aria-expanded')).toBe('true');
    expect(focusFirstIssue(root())).toBe(true);
    expect(document.activeElement).toBe(field('Meaning in simple English'));
    // IPA is not needed: most learners cannot type it.
    expect(field('American pronunciation').getAttribute('aria-invalid')).not.toBe('true');
  });
});
