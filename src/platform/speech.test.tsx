// A .tsx test so it runs in the dom project, which loads Solid's browser build, as the app does:
// a signal write shows after flush(). The node project loads Solid's server build, where a signal
// read shows a write at once and only memos and effects do not update.
// jsdom has no speech synthesis, like a browser without it.
import { createRoot, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeEventSource } from '~/test/fake-events';
import {
  chooseVoice,
  createVoices,
  isSpeechSupported,
  SpeechError,
  type SpeechHost,
  speak,
  stopSpeaking,
} from './speech';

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
  speaking = false;
  pending = false;
  readonly calls: string[] = [];
  readonly spoken: FakeUtterance[] = [];

  getVoices() {
    return this.voices;
  }
  cancel() {
    this.calls.push('cancel');
    this.speaking = false;
    this.pending = false;
  }
  speak(utterance: FakeUtterance) {
    this.calls.push(`speak ${utterance.text}`);
    this.spoken.push(utterance);
    this.speaking = true;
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
      // Firefox for Android names the language with three letters.
      voice('us-three-letter', 'eng-US-f000'),
      voice('uk-three-letter', 'eng-GB-m001'),
      voice('english', 'en'),
      voice('english-three-letter', 'eng'),
      voice('australian', 'en-AU'),
      voice('french', 'fr-FR'),
    ];
    synth.emit('voiceschanged', undefined);
    flush();

    const uris = (list: readonly SpeechSynthesisVoice[]) => list.map((v) => v.voiceURI);
    expect(uris(voices().us)).toEqual(['us-dash', 'us-underscore', 'us-lower', 'us-three-letter']);
    expect(uris(voices().uk)).toEqual(['uk-dash', 'uk-variant', 'uk-three-letter']);
  });

  // What Chrome lists on a Mac, shortened.
  const mac = [
    'Albert',
    'Bad News',
    'Eddy (English (US))',
    'Fred',
    'Grandma (English (US))',
    'Samantha',
    'Zoe (Enhanced)',
    'Ava (Premium)',
    'Zarvox',
    'Google US English',
  ];
  const listedUs = (names: readonly string[]) => {
    const synth = new FakeSynth();
    synth.voices = names.map((name) => voice(name, 'en-US', !name.startsWith('Google')));
    return createVoices(synth)().us.map((v) => v.name);
  };

  it('leaves out jokes and robots, and puts the most natural voices first', () => {
    expect(listedUs(mac)).toEqual([
      'Ava (Premium)',
      'Zoe (Enhanced)',
      'Samantha',
      'Google US English',
    ]);
  });

  it('lists them all when the device has no other voice', () => {
    expect(listedUs(['Fred', 'Eddy (English (US))'])).toEqual(['Fred', 'Eddy (English (US))']);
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

describe('without speech synthesis', () => {
  it('reports no support, lists no voices, stops nothing, and speak() rejects without throwing', async () => {
    expect('speechSynthesis' in globalThis).toBe(false);
    expect(isSpeechSupported()).toBe(false);
    expect(createVoices()()).toEqual({ us: [], uk: [] });

    let spoken: Promise<void> | undefined;
    expect(() => {
      spoken = speak('word', { accent: 'us', rate: 1 });
    }).not.toThrow();
    await expect(spoken).rejects.toMatchObject({ reason: 'synthesis-unavailable' });
    expect(() => stopSpeaking()).not.toThrow();
  });

  it('reports support only when both speechSynthesis and SpeechSynthesisUtterance exist', () => {
    expect(isSpeechSupported({ speechSynthesis: {}, SpeechSynthesisUtterance: class {} })).toBe(
      true,
    );
    expect(isSpeechSupported({ speechSynthesis: {} })).toBe(false);
  });
});

describe('speak', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('speaks in the accent with the saved voice, without cancelling when nothing plays', () => {
    const { synth, host, last } = speechWith([samantha, daniel, googleUk]);

    void speak('colour', { accent: 'uk', rate: 1, voiceURI: 'google-uk' }, host);

    // iOS Safari can drop an utterance spoken right after cancel().
    expect(synth.calls).toEqual(['speak colour']);
    expect(last().lang).toBe('en-GB');
    expect(last().voice).toBe(googleUk);
  });

  it.each(['speaking', 'pending'] as const)('cuts off speech that is %s first', (state) => {
    const { synth, host } = speechWith([samantha]);
    synth[state] = true;

    void speak('colour', { accent: 'us', rate: 1 }, host);

    expect(synth.calls).toEqual(['cancel', 'speak colour']);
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

  it.each([
    {
      what: 'a later speak()',
      cutOff: (host: SpeechHost) => void speak('two', { accent: 'us', rate: 1 }, host),
      calls: ['speak one', 'cancel', 'speak two'],
    },
    {
      what: 'stopSpeaking()',
      cutOff: (host: SpeechHost) => stopSpeaking(host),
      calls: ['speak one', 'cancel'],
    },
  ])(
    'resolves when $what cuts it off, even if the browser sends no event (Firefox)',
    async ({ cutOff, calls }) => {
      const { synth, host } = speechWith([samantha]);
      const first = speak('one', { accent: 'us', rate: 1 }, host);

      cutOff(host);

      await expect(first).resolves.toBeUndefined();
      expect(synth.calls).toEqual(calls);
    },
  );

  it('resolves after a time limit when the browser never reports the end', async () => {
    const { host } = speechWith([samantha]);
    let settled = false;
    // At half speed, 200 characters take about half a minute to say.
    void speak('a'.repeat(200), { accent: 'us', rate: 0.5 }, host).then(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(30_000);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(settled).toBe(true);
  });
});
