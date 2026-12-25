import type { JSX } from '@solidjs/web';
import { screen, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import type { UserStore } from '~/data/store';
import { DEFAULT_SETTINGS, type Settings } from '~/domain/settings';
import { AppContext, type AppServices } from '~/features/context';
import type { VoiceChoices } from '~/platform';
import { NOW } from '~/test/cards';
import { GRAMMAR, QUESTION, VOCAB } from '~/test/content';
import { FakeEventSource } from '~/test/fake-events';
import { renderTest } from '~/test/render';
import { noVoice } from '~/test/voice';
import { ToastRegion } from '~/ui';
import { CardView } from './CardView';

function render(view: () => JSX.Element, settings: Partial<Settings> = {}, voices?: VoiceChoices) {
  const app = {
    now: () => NOW,
    store: {} as UserStore,
    ai: {} as AiClient,
    voice: noVoice,
    settings: () => ({ ...DEFAULT_SETTINGS, ...settings }),
    prefs: {
      voices: () => voices ?? { us: undefined, uk: undefined },
      setVoice: () => {},
    },
  } as unknown as AppServices;
  renderTest(() => (
    <AppContext value={app}>
      {view()}
      <ToastRegion />
    </AppContext>
  ));
}

function voice(voiceURI: string, lang: string): SpeechSynthesisVoice {
  return { voiceURI, name: voiceURI, lang, localService: true, default: false };
}

class FakeUtterance extends FakeEventSource<{
  end: undefined;
  error: { error: SpeechSynthesisErrorCode };
}> {
  lang = '';
  rate = 1;
  voice: SpeechSynthesisVoice | null = null;
  constructor(readonly text: string) {
    super();
  }
}

/** A device whose speech synthesis has only these voices. */
function deviceVoices(voices: SpeechSynthesisVoice[]) {
  const spoken: FakeUtterance[] = [];
  const synth = Object.assign(new FakeEventSource<{ voiceschanged: undefined }>(), {
    getVoices: () => voices,
    cancel: () => {},
    speak: (utterance: FakeUtterance) => spoken.push(utterance),
  });
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  return spoken;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CardView: a word or phrase', () => {
  it('shows the meaning, translations in the learner’s order, examples, family and mistakes', async () => {
    render(() => <CardView kind="vocab" content={VOCAB} />);

    expect(screen.getByRole('heading', { level: 2, name: 'meticulous' })).toBeTruthy();
    expect(screen.getByText('formal')).toBeTruthy();
    expect(screen.getByText('/məˈtɪkjələs/')).toBeTruthy();
    expect(screen.getByText('/məˈtɪkjʊləs/')).toBeTruthy();
    expect(screen.getByText('adjective')).toBeTruthy();
    expect(screen.getByText('Very careful about every small detail.')).toBeTruthy();
    // Settings put Uzbek first; the card stored Russian first.
    const languages = screen.getAllByRole('term').map((term) => term.textContent);
    expect(languages).toEqual(['Uzbek', 'Russian']);
    expect(screen.getByText('sinchkov').getAttribute('lang')).toBe('uz');
    expect(screen.getByText('Also said of a strict inspector.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Examples' })).toBeTruthy();
    expect(screen.getByText('She keeps meticulous notes of every experiment.')).toBeTruthy();
    expect(screen.getByText('meticulously')).toBeTruthy();
    expect(screen.getByText('Not "meticulious".')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Practice sentences (1)' }));
    expect(await screen.findByText('Answer: meticulous')).toBeTruthy();
  });

  it('hides a play button the device has no voice for, and speaks with the saved voice and speed', async () => {
    const spoken = deviceVoices([voice('google-uk', 'en-GB'), voice('daniel', 'en-GB')]);
    render(
      () => <CardView kind="vocab" content={VOCAB} />,
      { accent: 'uk', speechRate: 0.8 },
      {
        us: undefined,
        uk: 'daniel',
      },
    );

    // The learner's accent comes first; this device has no American voice.
    const accents = within(screen.getByRole('list', { name: 'Pronunciation' })).getAllByRole(
      'listitem',
    );
    expect(accents.map((accent) => accent.textContent)).toEqual([
      expect.stringContaining('British'),
      expect.stringContaining('American'),
    ]);
    expect(screen.queryByRole('button', { name: 'Play the American pronunciation' })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Play the British pronunciation' }));
    expect(spoken).toHaveLength(1);
    expect(spoken[0]).toMatchObject({ text: 'meticulous', lang: 'en-GB', rate: 0.8 });
    expect(spoken[0]?.voice?.voiceURI).toBe('daniel');

    spoken[0]?.emit('error', { error: 'synthesis-failed' });
    expect(await screen.findByText('Could not play the word. Try again.')).toBeTruthy();
  });

  it('shows no play button on a device without speech', () => {
    render(() => <CardView kind="vocab" content={VOCAB} />);
    expect(screen.getByText('/məˈtɪkjələs/')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /pronunciation/ })).toBeNull();
  });

  it('shows no IPA line for a card without IPA; the word can still be played', () => {
    const content = { ...VOCAB, ipa: { us: '', uk: '' } };
    deviceVoices([voice('daniel', 'en-GB')]);
    render(() => <CardView kind="vocab" content={content} />);

    // Only the accent with a voice is left, with its play button and no IPA.
    const accents = within(screen.getByRole('list', { name: 'Pronunciation' })).getAllByRole(
      'listitem',
    );
    expect(accents.map((accent) => accent.textContent)).toEqual(['UKBritish']);
    expect(screen.getByRole('button', { name: 'Play the British pronunciation' })).toBeTruthy();
  });

  it('shows no pronunciation at all without IPA or a voice', () => {
    render(() => <CardView kind="vocab" content={{ ...VOCAB, ipa: { us: '', uk: '' } }} />);
    expect(screen.getByRole('heading', { name: 'meticulous' })).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Pronunciation' })).toBeNull();
  });

  it('shows only the parts it is given, as practice does before the answer', () => {
    render(() => <CardView kind="vocab" content={VOCAB} parts={['term', 'definitions']} />);

    expect(screen.getByRole('heading', { name: 'meticulous' })).toBeTruthy();
    expect(screen.getByText('Very careful about every small detail.')).toBeTruthy();
    expect(screen.queryByText('/məˈtɪkjələs/')).toBeNull();
    expect(screen.queryByText('sinchkov')).toBeNull();
    expect(screen.queryByText('She keeps meticulous notes of every experiment.')).toBeNull();
    expect(screen.queryByText('formal')).toBeNull();
  });
});

describe('CardView: grammar and questions', () => {
  it('shows a rule with its pattern, examples, mistakes, translations and practice prompts', async () => {
    render(() => <CardView kind="grammar" content={GRAMMAR} headingLevel={3} />);

    expect(screen.getByRole('heading', { level: 3, name: 'Third conditional' })).toBeTruthy();
    expect(screen.getByText(GRAMMAR.rule)).toBeTruthy();
    expect(screen.getByText(GRAMMAR.pattern)).toBeTruthy();
    expect(screen.getByText(GRAMMAR.examples[0] as string)).toBeTruthy();
    expect(screen.getByText('Not "If I would have known".')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 4, name: 'In your languages' })).toBeTruthy();
    expect(screen.getByRole('term').textContent).toBe('Uzbek');

    await userEvent.click(screen.getByRole('button', { name: 'Practice prompts (1)' }));
    expect(await screen.findByText('Answer: had studied')).toBeTruthy();
    expect(screen.getByText('The if part takes the past perfect.')).toBeTruthy();
  });

  it('shows a question with its answer, key points and code in a block the keyboard can scroll', () => {
    render(() => <CardView kind="question" content={QUESTION} />);

    expect(screen.getByRole('heading', { level: 2, name: QUESTION.question })).toBeTruthy();
    expect(screen.getByText(QUESTION.summary)).toBeTruthy();
    const points = within(screen.getByRole('article')).getAllByRole('listitem');
    expect(points.map((point) => point.textContent)).toEqual(QUESTION.keyPoints);
    const block = screen.getByRole('region', { name: 'Code example' });
    expect(block.tagName).toBe('PRE');
    expect(block.tabIndex).toBe(0);
    expect(within(block).getByText('messages = [*history, new_message]').tagName).toBe('CODE');
  });
});

describe('CardView: marks and actions', () => {
  it('marks the parts it is told changed, for sight and for screen readers', () => {
    const content = { ...VOCAB, examples: ['First.', 'Second.'], notes: 'Said of work.' };
    render(() => (
      <>
        <CardView
          kind="vocab"
          content={content}
          changed={new Set(['term', 'examples.1', 'notes'])}
        />
        <CardView kind="question" content={QUESTION} changed={new Set(['keyPoints.1'])} />
      </>
    ));

    expect(screen.getByRole('heading', { name: 'Changed: meticulous' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Changed: Notes' })).toBeTruthy();
    // Lists mark one entry at a time.
    const entries = (heading: string) =>
      within(screen.getByRole('heading', { name: heading }).closest('section') as HTMLElement)
        .getAllByRole('listitem')
        .map((item) => item.textContent);
    expect(entries('Examples')).toEqual(['First.', 'Changed: Second.']);
    expect(entries('Key points')).toEqual([
      'The client resends the history.',
      'Changed: Any server can answer any request.',
    ]);
  });

  it('draws a part again for each change that marks it, so its highlight fades in again', async () => {
    const [changed, setChanged] = createSignal<ReadonlySet<string>>(new Set(['term', 'gaps']));
    render(() => <CardView kind="vocab" content={VOCAB} changed={changed()} />);
    const term = () => screen.getByRole('heading', { level: 2 });
    const example = screen.getByText(VOCAB.examples[0] as string).closest('li');
    await userEvent.click(screen.getByRole('button', { name: /Practice sentences/ }));
    const marked = term();

    setChanged(new Set(['term', 'gaps']));
    flush();

    // A CSS animation plays once per element: the marked parts are new elements.
    expect(term()).not.toBe(marked);
    expect(term().textContent).toBe('Changed: meticulous');
    // Parts no change marks stay as they are, and an open part stays open.
    expect(screen.getByText(VOCAB.examples[0] as string).closest('li')).toBe(example);
    expect(screen.getByText('Answer: meticulous')).toBeTruthy();
  });

  it('puts an action at the end of each word family member, with one line about it', () => {
    render(() => (
      <CardView
        kind="vocab"
        content={VOCAB}
        familyAction={(member) => <button type="button">Learn {member.term}</button>}
        familyHint="Pick the ones to learn too."
      />
    ));

    expect(screen.getByRole('button', { name: 'Learn meticulously' })).toBeTruthy();
    expect(screen.getByText('Pick the ones to learn too.')).toBeTruthy();
  });
});
