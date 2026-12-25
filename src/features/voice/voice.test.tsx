// A .tsx test so it runs with Solid's browser build, as the app does (see prefs.test.tsx).
import { createRoot, createSignal, flush } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FieldText, Writing } from '~/domain/voice';
import { ListenError, type VoiceFiles } from '~/platform';
import { createFakeVoice } from '~/test/voice';
import { createVoice, VOICE_MESSAGES } from './voice';

interface Start {
  /** The field's text. `|` is the caret, or two of them around a selection. */
  field?: string;
  writes?: Writing;
  max?: number;
}

/** A field that listens, with someone to speak into it. */
function setup({ field = '|', writes = 'text', max }: Start = {}) {
  const { voice: device, speaker, setFiles, times } = createFakeVoice();
  const [before = '', selected = '', after] = field.split('|');
  const start = before.length;
  const end = after === undefined ? start : start + selected.length;
  let text: FieldText = {
    value: after === undefined ? before + selected : before + selected + after,
    caret: end,
  };
  const onEnd = vi.fn();
  const [disabled, setDisabled] = createSignal(false);
  let dispose = () => {};
  const voice = createRoot((done) => {
    dispose = done;
    return createVoice({
      voice: device,
      languages: () => ['en', 'uz', 'ru'],
      writes: () => writes,
      max: () => max,
      disabled,
      field: () => ({ value: text.value, start, end }),
      onWrite(next) {
        text = next;
        // The field tells what it holds after each change, also when the change is not its own.
        voice.changed(next.value);
      },
      onEnd,
    });
  });
  const status = () => {
    flush();
    return voice.state().status;
  };
  return {
    voice,
    speaker,
    setFiles,
    times,
    onEnd,
    dispose,
    status,
    text: () => text,
    disable(next: boolean) {
      setDisabled(next);
      flush();
    },
  };
}

/** The same, with the microphone on. */
function listening(start?: Start) {
  const field = setup(start);
  field.voice.toggle();
  field.speaker().start();
  return field;
}

afterEach(() => vi.restoreAllMocks());

describe('createVoice', () => {
  it('writes the words into the field as they are spoken', async () => {
    const { voice, speaker, status, text, onEnd } = setup();

    voice.toggle();
    expect(status()).toBe('starting');
    expect(speaker().options.languages).toEqual(['en', 'uz', 'ru']);
    speaker().start();
    expect(status()).toBe('listening');

    speaker().say('What is that?');
    expect(text().value).toBe('What is that?');
    speaker().say('What is the difference?');
    expect(text().value).toBe('What is the difference?');

    voice.toggle();
    expect(status()).toBe('finishing');
    expect(speaker().finish).toHaveBeenCalledOnce();
    expect(onEnd).not.toHaveBeenCalled();

    await speaker().end('What is the difference? Bugun kitob oʻqidim.');
    expect(status()).toBe('idle');
    expect(text().value).toBe('What is the difference? Bugun kitob oʻqidim.');
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('puts the words where the caret is, and in place of what is selected', async () => {
    const between = listening({ field: 'I| here.' });
    between.speaker().say('Lived.');
    expect(between.text()).toEqual({ value: 'I lived here.', caret: 7 });

    const selected = listening({ field: 'I |live| here.' });
    selected.speaker().say('Lived.');
    expect(selected.text().value).toBe('I lived here.');
    // What was heard was a mistake: the selected word is back.
    selected.speaker().say('');
    expect(selected.text()).toEqual({ value: 'I live here.', caret: 6 });

    const listed = listening({ field: 'put off the |meeting|\nbanana', writes: 'entries' });
    listed.speaker().say('Deadline.');
    expect(listed.text().value).toBe('put off the deadline\nbanana');
  });

  it('writes as the field needs it, and no more than it takes', () => {
    const phrase = listening({ writes: 'phrase' });
    phrase.speaker().say('Take into account.');
    expect(phrase.text().value).toBe('take into account');

    const short = listening({ max: 8 });
    short.speaker().say('Take into account.');
    expect(short.text().value.length).toBeLessThanOrEqual(8);
  });

  it('shows how loud it is, and nothing once it stops', () => {
    const { voice, speaker } = listening();
    speaker().options.onLevel(0.4, 1);
    flush();
    expect(voice.level()).toBe(0.4);
    voice.finish();
    flush();
    expect(voice.level()).toBe(0);
  });

  it('takes back what was said', async () => {
    const { voice, speaker, status, text, onEnd } = listening({ field: 'I live| here.' });
    speaker().say('in Tashkent');
    expect(text().value).toBe('I live in Tashkent here.');

    voice.undo();
    expect(text()).toEqual({ value: 'I live here.', caret: 6 });
    expect(status()).toBe('idle');
    expect(speaker().cancel).toHaveBeenCalledOnce();
    expect(onEnd).toHaveBeenCalledOnce();

    // Words that were still on their way come too late.
    await speaker().end('in Tashkent');
    expect(text().value).toBe('I live here.');
    voice.undo();
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('stops before it has begun', async () => {
    const { voice, speaker, status, onEnd } = setup();
    voice.toggle();
    voice.toggle();
    expect(status()).toBe('idle');
    expect(speaker().cancel).toHaveBeenCalledOnce();

    // Another field listens now, and there is one microphone: this one has nothing to explain.
    voice.toggle();
    await speaker().end('');
    expect(status()).toBe('idle');
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('stops at once for a field that is being saved, and leaves it as it is', async () => {
    const { voice, speaker, status, text, onEnd, disable } = listening();
    speaker().say('What is that?');
    disable(true);
    expect(status()).toBe('idle');
    expect(speaker().cancel).toHaveBeenCalledOnce();
    await speaker().end('What is that thing?');
    expect(text().value).toBe('What is that?');
    expect(onEnd).not.toHaveBeenCalled();

    disable(false);
    expect(status()).toBe('idle');
    voice.toggle();
    expect(status()).toBe('starting');
  });

  it('waits for the last words, whatever is pressed', () => {
    const { voice, speaker, status, times } = listening();
    voice.finish();
    voice.toggle();
    voice.finish();
    expect(status()).toBe('finishing');
    expect(times()).toBe(1);
    expect(speaker().finish).toHaveBeenCalledOnce();
  });

  it.each<[Writing, number]>([
    ['phrase', 1.5],
    ['name', 1.5],
    ['entry', 2.5],
    ['entries', 2.5],
    ['text', 5],
  ])('ends a %s by itself after %d seconds of silence', (writes, seconds) => {
    const { speaker, status } = listening({ writes });
    speaker().say('Hello', { quiet: seconds });
    expect(status()).toBe('listening');
    speaker().say('Hello', { quiet: seconds + 0.1 });
    expect(status()).toBe('finishing');
  });

  it('ends when nobody speaks, and after a long time', () => {
    const nobody = listening();
    nobody.speaker().say('', { quiet: null, seconds: 8 });
    expect(nobody.status()).toBe('listening');
    nobody.speaker().say('', { quiet: null, seconds: 8.1 });
    expect(nobody.status()).toBe('finishing');

    const long = listening();
    long.speaker().wait(300);
    // On a slow device, the words come later than they are said.
    long.speaker().say('And then', { seconds: 200 });
    expect(long.status()).toBe('listening');
    long.speaker().wait(300.1);
    expect(long.status()).toBe('finishing');

    // All of it is heard again at the end.
    const unseen = listening();
    unseen.speaker().say(null);
    unseen.speaker().wait(60);
    expect(unseen.status()).toBe('listening');
    unseen.speaker().wait(60.1);
    expect(unseen.status()).toBe('finishing');
  });

  it('waits on after a cough', () => {
    const { speaker, status, text } = listening({ field: 'a |b|', writes: 'phrase' });
    speaker().say('Musiqa.', { quiet: 2 });
    expect(text().value).toBe('a b');
    speaker().say('', { quiet: 8 });
    expect(status()).toBe('listening');
    speaker().say('', { quiet: 8.1, seconds: 12 });
    expect(status()).toBe('finishing');
  });

  it('takes any sound for words when only the end tells what was said', async () => {
    const { speaker, status, text } = listening({ writes: 'phrase' });
    speaker().say(null, { quiet: null, seconds: 8 });
    speaker().say(null, { quiet: 1.5 });
    expect(status()).toBe('listening');
    speaker().say(null, { quiet: 1.6 });
    expect(status()).toBe('finishing');
    await speaker().end('Hola.');
    expect(text().value).toBe('hola');
  });

  it('says when nothing was heard', async () => {
    const { voice, speaker, text, onEnd } = listening({ field: 'I live| here.' });
    speaker().say('in');
    voice.finish();
    await speaker().end('');
    expect(voice.state()).toEqual({ status: 'failed', message: VOICE_MESSAGES.nothing });
    expect(text().value).toBe('I live here.');
    expect(onEnd).toHaveBeenCalledOnce();

    // The field tells what it holds a moment after it was put back.
    voice.changed('I live here.');
    flush();
    expect(voice.state()).toMatchObject({ status: 'failed' });
    // The learner's next change, or the next try, takes the message away.
    voice.changed('I live here now.');
    flush();
    expect(voice.state()).toEqual({ status: 'idle' });
  });

  it('says nothing about a listening that ended elsewhere, as with another microphone', async () => {
    const { speaker, voice, status, onEnd } = listening();
    await speaker().end('');
    expect(status()).toBe('idle');
    expect(onEnd).toHaveBeenCalledOnce();

    // The same before the microphone was on.
    voice.toggle();
    await speaker().end('');
    expect(status()).toBe('idle');
  });

  it('has heard something when it was what is there already', async () => {
    const { speaker, status, text } = listening({ field: 'I |live| here.' });
    await speaker().end('Live.');
    expect(status()).toBe('idle');
    expect(text().value).toBe('I live here.');
  });

  it.each([
    ['denied', 'Orbit cannot use the microphone. Allow it in your browser settings.', false],
    ['no-microphone', 'No microphone was found.', false],
    ['busy', 'The microphone is not available. Another app may be using it.', false],
    ['silent', 'The microphone gives no sound. Check that it is on.', false],
    ['engine', 'Could not listen. Try again.', true],
    ['failed', 'Could not listen. Try again.', true],
  ] as const)('explains why it cannot listen: %s', async (reason, message, logged) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { voice, speaker, onEnd, status } = setup();
    voice.toggle();
    await speaker().fail(new ListenError(reason));
    expect(voice.state()).toEqual({ status: 'failed', message });
    expect(onEnd).toHaveBeenCalledOnce();
    // Only what the learner cannot solve is for the console.
    expect(log).toHaveBeenCalledTimes(logged ? 1 : 0);

    voice.toggle();
    expect(status()).toBe('starting');
  });

  it('keeps what was heard before it broke', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { speaker, text, voice } = listening();
    speaker().say('I would rather');
    await speaker().fail(new Error('Something unknown'));
    expect(text().value).toBe('I would rather');
    expect(voice.state()).toEqual({ status: 'failed', message: VOICE_MESSAGES.failed });
  });

  it('takes back a guess when the microphone goes away and nothing was said', async () => {
    const { speaker, text, voice } = listening({ field: 'I live here.|' });
    speaker().say('Ha');
    expect(text().value).toBe('I live here. Ha');
    await speaker().fail(new ListenError('busy'));
    expect(text().value).toBe('I live here.');
    expect(voice.state()).toEqual({ status: 'failed', message: VOICE_MESSAGES.busy });
  });

  it('ends when the learner types, or saves what it says', async () => {
    const { voice, speaker, status, text } = listening();
    speaker().say('What is that?');
    voice.changed('What is that? a');
    expect(status()).toBe('idle');
    expect(speaker().cancel).toHaveBeenCalledOnce();
    await speaker().end('What is that thing?');
    expect(text().value).toBe('What is that?');
  });

  it('ends when the app is not on the screen, and with the field', () => {
    const hidden = listening();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(hidden.status()).toBe('finishing');
    vi.restoreAllMocks();

    const gone = listening();
    gone.dispose();
    expect(gone.speaker().cancel).toHaveBeenCalledOnce();
  });

  it('does not listen to someone who left while the browser asked for the microphone', () => {
    const { voice, speaker, status, onEnd } = setup();
    voice.toggle();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    speaker().start();
    expect(status()).toBe('idle');
    expect(speaker().cancel).toHaveBeenCalledOnce();
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('waits until this device knows whether it has the speech models', async () => {
    const { voice, setFiles, status, times } = setup();
    /** Presses the microphone too early, does `meanwhile`, and then the device knows. */
    const press = async (files: VoiceFiles, meanwhile = () => {}) => {
      await setFiles({ state: 'checking' });
      voice.toggle();
      // The field tells again what it holds.
      voice.changed('');
      expect(status()).toBe('starting');
      meanwhile();
      await setFiles(files);
    };
    await press({ state: 'missing', size: 36_100_000 });
    expect(times()).toBe(0);
    expect(status()).toBe('offered');
    voice.toggle();

    await press({ state: 'ready', size: 36_100_000 });
    expect(times()).toBe(1);
    expect(status()).toBe('starting');
    voice.toggle();

    // The learner need not wait for it.
    await press({ state: 'ready', size: 36_100_000 }, voice.toggle);
    expect(status()).toBe('idle');
    await press({ state: 'ready', size: 36_100_000 }, voice.undo);
    expect(status()).toBe('idle');
    // They type instead.
    await press({ state: 'ready', size: 36_100_000 }, () => voice.changed('a'));
    expect(status()).toBe('idle');
    expect(times()).toBe(1);
  });

  it('offers the speech models where they are missing, and does not listen', async () => {
    const { voice, setFiles, status, times } = setup();
    await setFiles({ state: 'missing', size: 36_100_000 });
    voice.toggle();
    expect(status()).toBe('offered');
    voice.toggle();
    expect(status()).toBe('idle');

    voice.toggle();
    voice.changed('Typing goes on.');
    expect(status()).toBe('offered');
    await setFiles({ state: 'ready', size: 36_100_000 });
    expect(status()).toBe('idle');
    expect(times()).toBe(0);
    // Removed again in Settings: nobody asked for them here.
    await setFiles({ state: 'missing', size: 36_100_000 });
    expect(status()).toBe('idle');

    await setFiles({ state: 'ready', size: 36_100_000 });
    voice.toggle();
    expect(status()).toBe('starting');
  });
});
