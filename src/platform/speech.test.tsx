// A .tsx test so it runs in the dom project, which loads Solid's reactive browser build.
// The node project loads Solid's server build, where signals do not react.
import { createRoot, flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { FakeEventSource } from '~/test/fake-events';
import { chooseVoice, createVoices, SpeechError, speak } from './speech';

function voice(voiceURI: string, lang: string, localService = true): SpeechSynthesisVoice {
  return { voiceURI, name: voiceURI, lang, localService, default: false };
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

class FakeSynth extends FakeEventSource<{ voiceschanged: undefined }> {
  voices: SpeechSynthesisVoice[] = [];
  readonly calls: string[] = [];
  readonly spoken: FakeUtterance[] = [];

  getVoices() {
    return this.voices;
  }
  cancel() {
    this.calls.push('cancel');
  }
  speak(utterance: FakeUtterance) {
    this.calls.push(`speak ${utterance.text}`);
    this.spoken.push(utterance);
  }
}

function speechWith(voices: SpeechSynthesisVoice[]) {
  const synth = new FakeSynth();
  synth.voices = voices;
  const host = { synth, createUtterance: (text: string) => new FakeUtterance(text) };
  const last = () => {
    const utterance = synth.spoken.at(-1);
    if (!utterance) throw new Error('Nothing was spoken.');
    return utterance;
  };
  return { synth, host, last };
}

const daniel = voice('daniel', 'en-GB');
const googleUk = voice('google-uk', 'en-GB', false);
const samantha = voice('samantha', 'en-US');

describe('chooseVoice', () => {
  it.each([
    {
      when: 'the saved voice while the device has it',
      voices: [daniel, googleUk],
      saved: 'google-uk',
      want: 'google-uk',
    },
    {
      when: 'a local voice when the saved one is gone',
      voices: [googleUk, daniel],
      saved: 'removed-voice',
      want: 'daniel',
    },
    {
      when: 'the first voice when none is local',
      voices: [googleUk, voice('google-uk-2', 'en-GB', false)],
      saved: undefined,
      want: 'google-uk',
    },
    { when: 'nothing when the device has no voice', voices: [], saved: 'daniel', want: undefined },
  ])('picks $when', ({ voices, saved, want }) => {
    expect(chooseVoice(voices, saved)?.voiceURI).toBe(want);
  });
});

describe('createVoices', () => {
  it('starts empty while voices load, then groups them by accent', () => {
    const synth = new FakeSynth();
    const voices = createVoices(synth);
    expect(voices()).toEqual({ us: [], uk: [] });

    synth.voices = [
      voice('us-dash', 'en-US'),
      voice('us-underscore', 'en_US'),
      voice('us-lower', 'en-us'),
      voice('uk-dash', 'en-GB'),
      voice('uk-variant', 'en-GB-x-rp'),
      voice('english', 'en'),
      voice('australian', 'en-AU'),
      voice('french', 'fr-FR'),
    ];
    synth.emit('voiceschanged', undefined);
    flush();

    const uris = (list: readonly SpeechSynthesisVoice[]) => list.map((v) => v.voiceURI);
    expect(uris(voices().us)).toEqual(['us-dash', 'us-underscore', 'us-lower']);
    expect(uris(voices().uk)).toEqual(['uk-dash', 'uk-variant']);
  });

  it('removes its listener when its owner is disposed', () => {
    const synth = new FakeSynth();
    const dispose = createRoot((dispose) => {
      createVoices(synth);
      return dispose;
    });
    expect(synth.listenerCount).toBe(1);

    dispose();
    expect(synth.listenerCount).toBe(0);
  });
});

describe('speak', () => {
  it('cuts off current speech, then speaks in the accent with the saved voice', () => {
    const { synth, host, last } = speechWith([samantha, daniel, googleUk]);

    void speak('colour', { accent: 'uk', rate: 1, voiceURI: 'google-uk' }, host);

    expect(synth.calls).toEqual(['cancel', 'speak colour']);
    expect(last().lang).toBe('en-GB');
    expect(last().voice).toBe(googleUk);
  });

  it('leaves the voice to the browser when the device has none for the accent', () => {
    const { host, last } = speechWith([daniel]);

    void speak('color', { accent: 'us', rate: 1 }, host);

    expect(last().lang).toBe('en-US');
    expect(last().voice).toBeNull();
  });

  it.each([
    [0.2, 0.5],
    [0.8, 0.8],
    [3, 1.5],
    [Number.NaN, 1],
  ])('turns rate %s into %s', (rate, want) => {
    const { host, last } = speechWith([samantha]);

    void speak('word', { accent: 'us', rate }, host);

    expect(last().rate).toBe(want);
  });

  it.each(['end', 'interrupted', 'canceled'] as const)(
    'resolves on %s: being cut off by a later speak is not a failure',
    async (outcome) => {
      const { host, last } = speechWith([samantha]);
      const spoken = speak('word', { accent: 'us', rate: 1 }, host);

      if (outcome === 'end') last().emit('end', undefined);
      else last().emit('error', { error: outcome });

      await expect(spoken).resolves.toBeUndefined();
    },
  );

  it('rejects with the browser error code on a real failure', async () => {
    const { host, last } = speechWith([samantha]);
    const spoken = speak('word', { accent: 'us', rate: 1 }, host);

    last().emit('error', { error: 'not-allowed' });

    await expect(spoken).rejects.toBeInstanceOf(SpeechError);
    await expect(spoken).rejects.toMatchObject({ reason: 'not-allowed' });
  });
});
