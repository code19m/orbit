// A .tsx test so it runs with Solid's browser build, as the app does (see prefs.test.tsx).
import { createRoot, flush } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { AiError } from '~/ai/client';
import { AI_MESSAGES } from '~/features/common';
import { type Clip, type Recording, RecordingError, type RecordOptions } from '~/platform';
import { createVoice, formatElapsed, insertText, VOICE_MESSAGES } from './voice';

const clip = (size = 3): Clip => ({
  blob: new Blob(['x'.repeat(size)], { type: 'audio/webm' }),
  mimeType: 'audio/webm',
  durationMs: 2000,
});

/** A recorder that opens at once and hands over `audio` when stopped. */
function fakeRecorder(audio: Clip = clip()) {
  const cancel = vi.fn();
  let options: RecordOptions | undefined;
  const record = vi.fn(async (given: RecordOptions = {}): Promise<Recording> => {
    options = given;
    let finish = (_clip: Clip) => {};
    const done = new Promise<Clip>((resolve) => {
      finish = resolve;
    });
    return {
      done,
      stop: async () => {
        finish(audio);
        return audio;
      },
      cancel,
    };
  });
  return { record, cancel, signal: () => options?.signal };
}

/** Lets pending promises and signal writes settle. */
async function settle() {
  for (let round = 0; round < 5; round += 1) await Promise.resolve();
  flush();
}

function setup(options: {
  record?: ReturnType<typeof fakeRecorder>['record'];
  transcribe?: (clip: Clip, signal: AbortSignal) => Promise<string>;
}) {
  const onText = vi.fn();
  const transcribe = vi.fn(options.transcribe ?? (async () => 'hello'));
  let dispose = () => {};
  const voice = createRoot((done) => {
    dispose = done;
    return createVoice({ transcribe, onText, record: options.record ?? fakeRecorder().record });
  });
  return { voice, onText, transcribe, dispose };
}

describe('createVoice', () => {
  it('records, writes down what was said and hands over the trimmed words', async () => {
    const recorder = fakeRecorder();
    const { voice, onText, transcribe } = setup({
      record: recorder.record,
      transcribe: async () => '  regardless of the weather \n',
    });

    voice.toggle();
    await settle();
    expect(voice.state()).toEqual({ status: 'recording', elapsedMs: 0 });

    voice.toggle();
    await settle();

    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(onText).toHaveBeenCalledWith('regardless of the weather');
    expect(voice.state()).toEqual({ status: 'idle' });
  });

  it('opens the microphone once for two quick taps', async () => {
    const recorder = fakeRecorder();
    const { voice } = setup({ record: recorder.record });

    voice.toggle();
    voice.toggle();
    await settle();

    expect(recorder.record).toHaveBeenCalledTimes(1);
    expect(voice.state().status).toBe('recording');
  });

  it('keeps the clip when writing it down fails, and Try again sends the same clip', async () => {
    const audio = clip();
    const transcribe = vi
      .fn<(clip: Clip, signal: AbortSignal) => Promise<string>>()
      .mockRejectedValueOnce(new AiError('network'))
      .mockResolvedValueOnce('anyway');
    const { voice, onText } = setup({ record: fakeRecorder(audio).record, transcribe });

    voice.toggle();
    await settle();
    voice.toggle();
    await settle();
    expect(voice.state()).toEqual({ status: 'failed', message: AI_MESSAGES.network, clip: audio });

    voice.retry();
    await settle();

    expect(transcribe).toHaveBeenNthCalledWith(2, audio, expect.any(AbortSignal));
    expect(onText).toHaveBeenCalledWith('anyway');
  });

  it('says nothing was heard for an empty answer, and does not send an empty clip', async () => {
    const quiet = setup({ transcribe: async () => '   ' });
    quiet.voice.toggle();
    await settle();
    quiet.voice.toggle();
    await settle();
    expect(quiet.voice.state()).toEqual({
      status: 'failed',
      message: 'Nothing was heard. Try again a little closer to the microphone.',
      clip: null,
    });

    const empty = setup({ record: fakeRecorder(clip(0)).record });
    empty.voice.toggle();
    await settle();
    empty.voice.toggle();
    await settle();
    expect(empty.transcribe).not.toHaveBeenCalled();
    expect(empty.voice.state()).toMatchObject({ message: VOICE_MESSAGES.nothing });
    expect(empty.onText).not.toHaveBeenCalled();
  });

  it.each([
    ['denied', 'Orbit cannot use the microphone. Allow it in your browser settings.'],
    ['no-microphone', 'No microphone was found.'],
  ] as const)('explains a %s microphone', async (reason, message) => {
    const record = vi.fn(async () => {
      throw new RecordingError(reason);
    });
    const { voice } = setup({ record });

    voice.toggle();
    await settle();

    expect(voice.state()).toEqual({ status: 'failed', message, clip: null });
  });

  it('shows nothing when the recording was cancelled', async () => {
    const record = vi.fn(async () => {
      throw new RecordingError('canceled');
    });
    const { voice } = setup({ record });

    voice.toggle();
    await settle();

    expect(voice.state()).toEqual({ status: 'idle' });
  });

  it('turns the microphone off and drops the answer when the field goes away', async () => {
    const recorder = fakeRecorder();
    let answer = (_text: string) => {};
    const { voice, onText, dispose } = setup({
      record: recorder.record,
      transcribe: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });

    voice.toggle();
    await settle();
    voice.toggle();
    await settle();
    dispose();
    answer('too late');
    await settle();

    expect(recorder.signal()?.aborted).toBe(true);
    expect(onText).not.toHaveBeenCalled();
  });
});

describe('insertText', () => {
  it('adds to the end of the text, with a space, when the field was not used yet', () => {
    expect(insertText('regardless', 'of the weather', null)).toEqual({
      value: 'regardless of the weather',
      caret: 25,
    });
    expect(insertText('', 'hello', null)).toEqual({ value: 'hello', caret: 5 });
  });

  it('puts the words at the caret or in place of the selection, spaced from their neighbours', () => {
    expect(insertText('We went', 'anyway', { start: 2, end: 2 })).toEqual({
      value: 'We anyway went',
      caret: 9,
    });
    expect(insertText('a b c', 'X', { start: 2, end: 3 })).toEqual({ value: 'a X c', caret: 3 });
    expect(insertText('end ', 'word', { start: 4, end: 4 })).toEqual({
      value: 'end word',
      caret: 8,
    });
  });
});

describe('formatElapsed', () => {
  it('shows minutes and seconds', () => {
    expect(formatElapsed(7_400)).toBe('0:07');
    expect(formatElapsed(60_000)).toBe('1:00');
  });
});
