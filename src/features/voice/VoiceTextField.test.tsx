import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { AppContext, type AppServices } from '~/features/context';
import type { VoiceInput } from '~/platform';
import { renderTest } from '~/test/render';
import { createFakeVoice, noVoice } from '~/test/voice';
import { ToastRegion } from '~/ui';
import { VoiceModels, VoiceModelsMessage } from './VoiceModels';
import { VoiceTextField, type VoiceTextFieldProps } from './VoiceTextField';

const MODELS = 36_100_000;

/** The time between two presses in milliseconds. A double click has next to none. */
let between = 1000;
beforeEach(() => {
  between = 1000;
  let now = 0;
  vi.spyOn(Event.prototype, 'timeStamp', 'get').mockImplementation(() => {
    now += between;
    return now;
  });
});
afterEach(() => vi.restoreAllMocks());

interface Start extends Partial<VoiceTextFieldProps> {
  voice?: VoiceInput;
}

/** A form with a field to speak into, and another control after it. */
function setup({ voice, value: start = '', ...props }: Start = {}) {
  const fake = createFakeVoice();
  const [value, setValue] = createSignal(start);
  const [other, setOther] = createSignal('');
  const [saving, setSaving] = createSignal(false);
  const [online, setOnline] = createSignal(true);
  const onSubmit = vi.fn((event: SubmitEvent) => event.preventDefault());
  const onClose = vi.fn();
  const app = {
    voice: voice ?? fake.voice,
    online,
    settings: () => DEFAULT_SETTINGS,
  } as unknown as AppServices;
  renderTest(() => (
    <AppContext value={app}>
      <form onSubmit={onSubmit} onKeyDown={({ key }) => key === 'Escape' && onClose()}>
        <VoiceTextField
          label="Text"
          disabled={saving()}
          {...props}
          value={value()}
          onChange={setValue}
        />
        <VoiceTextField label="Other" value={other()} onChange={setOther} />
        <button type="submit">Save</button>
      </form>
      <VoiceModels removable />
      <VoiceModelsMessage />
      <ToastRegion />
    </AppContext>
  ));
  return {
    ...fake,
    value,
    other,
    onSubmit,
    onClose,
    setSaving(next: boolean) {
      setSaving(next);
      flush();
    },
    setOnline(next: boolean) {
      setOnline(next);
      flush();
    },
  };
}

const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Text' });
/** The microphones of the two fields. One that listens is not among them. */
const microphones = () => screen.queryAllByRole('button', { name: 'Speak instead of typing' });
const microphone = () => microphones()[0] as HTMLElement;
const stop = () => screen.getByRole('button', { name: 'Stop listening' });
const save = () => screen.getByRole('button', { name: 'Save' });

/** Presses the microphone, and the device begins to hear. */
async function listen(start?: Start) {
  const page = setup(start);
  await userEvent.click(microphone());
  page.speaker().start();
  return page;
}

describe('VoiceTextField', () => {
  it('writes what is said, and says what it listens for', async () => {
    const { speaker, value } = await listen();
    expect(screen.getByRole('status').textContent).toBe('Listening');
    expect(screen.getByText('English, Uzbek, Russian')).toBeTruthy();

    speaker().say('Men bugun');
    expect(field().value).toBe('Men bugun');
    await userEvent.click(stop());
    expect(speaker().finish).toHaveBeenCalledOnce();
    expect(screen.getByText('Writing down what you said')).toBeTruthy();
    // One button for all of it, so the focus was never lost.
    expect(document.activeElement).toBe(microphone());

    await speaker().end('Men bugun kitob oʻqidim.');
    expect(value()).toBe('Men bugun kitob oʻqidim.');
    expect(screen.queryByText('Writing down what you said')).toBeNull();
    expect(document.activeElement).toBe(field());
  });

  it('listens for one language where only one belongs', async () => {
    const { speaker } = await listen({ hears: 'ru' });
    expect(speaker().options.languages).toEqual(['ru']);
    expect(screen.getByText('Russian')).toBeTruthy();
  });

  it('adds to the end before the learner was in the field, and where they were after', async () => {
    const untouched = await listen({ value: 'I live here.' });
    untouched.speaker().say('And I like it.');
    expect(field().value).toBe('I live here. And I like it.');
    await userEvent.keyboard('{Escape}');

    await userEvent.click(field());
    field().setSelectionRange(6, 6);
    await userEvent.click(microphone());
    untouched.speaker().start();
    untouched.speaker().say('And work.');
    expect(field().value).toBe('I live and work here.');
    // The caret goes with the words.
    field().focus();
    untouched.speaker().say('And work right.');
    expect(field().value).toBe('I live and work right here.');
    await Promise.resolve();
    expect(field().selectionStart).toBe('I live and work right'.length);
  });

  it('leaves the caret behind the words', async () => {
    const { speaker } = setup({ value: 'I live here.' });
    await userEvent.click(field());
    field().setSelectionRange(6, 6);
    await userEvent.click(microphone());
    speaker().start();
    speaker().say('and work');
    await speaker().end('and work');
    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe('I live and work'.length);
    expect(field().selectionEnd).toBe('I live and work'.length);
  });

  it('takes Enter as the end of speaking, and only the next one as Save', async () => {
    const { speaker, onSubmit } = await listen();
    speaker().say('serendipity');
    await userEvent.click(field());
    // Held down for a moment, it is still one.
    await userEvent.keyboard('{Enter>3/}');
    expect(speaker().finish).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();

    // The words are there: nobody has to wait for the last check of them.
    await userEvent.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  describe('a key that is held down', () => {
    /** The key goes down, or is still down and says so again. Returns whether it does anything. */
    const down = (key: string, repeat: boolean) =>
      (document.activeElement as Element).dispatchEvent(
        new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true }),
      );

    it('is one press, also when the listening is over', async () => {
      const { speaker, onSubmit, onClose } = await listen();
      speaker().say('serendipity');
      const user = userEvent.setup();
      await user.click(field());
      await user.keyboard('{Enter>}');
      await speaker().end('Serendipity.');
      expect(down('Enter', true)).toBe(false);
      // Another key has not been pressed yet.
      expect(down('a', true)).toBe(true);
      await user.keyboard('{/Enter}{Enter}');
      expect(onSubmit).toHaveBeenCalledOnce();

      await user.click(microphone());
      speaker().start();
      await user.keyboard('{Escape>}');
      expect(speaker().cancel).toHaveBeenCalledOnce();
      expect(down('Escape', true)).toBe(false);
      expect(onClose).not.toHaveBeenCalled();
      // Another window got the end of that press, so this is a new one. All of it counts.
      expect(down('Escape', false)).toBe(true);
      expect(onClose).toHaveBeenCalledOnce();
      expect(down('Escape', true)).toBe(true);
    });

    it('takes back what one field heard, not the other', async () => {
      const { speaker, value, other, onClose } = await listen();
      speaker().say('serendipity');
      await userEvent.click(stop());
      // The last words of the first field are still on their way.
      await userEvent.click(microphones()[1] as HTMLElement);
      speaker().start();
      speaker().say('And then?');
      expect(other()).toBe('And then?');
      down('Escape', false);
      flush();
      expect(other()).toBe('');
      down('Escape', true);
      flush();
      expect(value()).toBe('serendipity');
      expect(onClose).not.toHaveBeenCalled();
    });

    it('starts the listening, and does not end it again', async () => {
      const { speaker, times } = setup();
      microphone().focus();
      await userEvent.keyboard('{Enter>}');
      expect(times()).toBe(1);
      // A browser clicks the button again and again, unless this does nothing.
      expect(down('Enter', true)).toBe(false);
      speaker().start();
      expect(down('Enter', true)).toBe(false);
      expect(speaker().finish).not.toHaveBeenCalled();
    });
  });

  it('leaves Enter to the other controls', async () => {
    const { speaker, onSubmit } = await listen();
    speaker().say('serendipity');
    save().focus();
    await userEvent.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('takes back what was said with Escape, and does not close what is around it', async () => {
    const { speaker, onClose } = await listen({ value: 'I live here.' });
    speaker().say('And I like it.');
    await userEvent.keyboard('{Escape}');
    expect(field().value).toBe('I live here.');
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field());

    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('gives the keys to the field that listens last', async () => {
    const { speaker, value, other, onClose } = await listen();
    speaker().say('serendipity');
    await userEvent.click(stop());
    // The last words are still being worked out.
    await userEvent.click(microphones()[1] as HTMLElement);
    speaker().start();
    speaker().say('And then?');
    expect(other()).toBe('And then?');
    await userEvent.keyboard('{Escape}');
    expect(other()).toBe('');
    expect(value()).toBe('serendipity');

    await userEvent.keyboard('{Escape}');
    expect(value()).toBe('');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not take the learner away from what they went on to', async () => {
    const { speaker } = await listen();
    speaker().say('serendipity');
    save().focus();
    await speaker().end('serendipity');
    expect(document.activeElement).toBe(save());

    // In Safari, a button that is pressed gets no focus.
    await userEvent.click(microphone());
    speaker().start();
    (document.activeElement as HTMLElement).blur();
    save().dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await speaker().end('serendipity');
    expect(document.activeElement).toBe(document.body);

    // The next time, they stay.
    await userEvent.click(microphone());
    speaker().start();
    (document.activeElement as HTMLElement).blur();
    await speaker().end('serendipity');
    expect(document.activeElement).toBe(field());
  });

  it('stops when the field is being saved', async () => {
    const { speaker, value, setSaving } = await listen();
    speaker().say('serendipity');
    setSaving(true);
    expect(speaker().cancel).toHaveBeenCalledOnce();
    expect(screen.queryByText('Listening')).toBeNull();
    await speaker().end('serendipity now');
    expect(value()).toBe('serendipity');
  });

  it('opens no keyboard on a phone, unless it was open', async () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    const { speaker } = await listen();
    await speaker().end('serendipity');
    expect(document.activeElement).toBe(microphone());

    await userEvent.click(field());
    await userEvent.click(microphone());
    speaker().start();
    await userEvent.click(stop());
    await speaker().end('serendipity');
    expect(document.activeElement).toBe(field());
  });

  it('goes on behind the last words, also in a field without the focus', async () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    const { speaker, value } = setup({ value: 'I live here.' });
    await userEvent.click(field());
    field().setSelectionRange(6, 6);
    field().blur();
    const say = async (text: string) => {
      await userEvent.click(microphone());
      speaker().start();
      await speaker().end(text);
    };
    await say('and work');
    await say('and sleep');
    expect(value()).toBe('I live and work and sleep here.');

    // The learner puts the caret somewhere else.
    await userEvent.click(field());
    field().setSelectionRange(1, 1);
    await say('still');
    expect(value()).toBe('I still live and work and sleep here.');
  });

  it('takes a double click for one', async () => {
    between = 0;
    const { speaker, times } = setup();
    await userEvent.dblClick(microphone());
    speaker().start();
    expect(times()).toBe(1);
    expect(stop()).toBeTruthy();
  });

  it('says why it cannot listen', async () => {
    const { speaker } = await listen();
    await userEvent.click(stop());
    await speaker().end('');
    expect(screen.getByRole('alert').textContent).toBe(
      'Nothing was heard. Try again a little closer to the microphone.',
    );
    await userEvent.type(field(), 's');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('has no microphone where the browser cannot do it', () => {
    setup({ voice: noVoice });
    expect(microphones()).toHaveLength(0);
  });

  it('has no microphone for what nobody can say', () => {
    setup({ silent: true });
    expect(microphones()).toHaveLength(1);
  });

  it('has no microphone for a language that this device has no model for', () => {
    const { voice } = createFakeVoice();
    voice.hears.mockImplementation((language) => language !== 'de');
    setup({ voice, hears: 'de' });
    expect(microphones()).toHaveLength(1);
  });

  it('offers the speech model first, and shows how the download goes', async () => {
    const { voice, setFiles, times } = setup();
    await setFiles({ state: 'missing', size: MODELS });
    await userEvent.click(microphone());
    const [offer] = screen.getAllByRole('button', { name: 'Download voice input' });
    expect(screen.getByRole('status').textContent).toBe('Voice input');
    expect(screen.getAllByText('36 MB')).toHaveLength(2);

    await userEvent.click(offer as HTMLElement);
    expect(voice.download).toHaveBeenCalledOnce();
    expect(times()).toBe(0);
    await setFiles({ state: 'ready', size: MODELS });
    expect(offer?.isConnected).toBe(false);
    expect(await screen.findByText('Voice input is ready.')).toBeTruthy();
    // The button that had the focus is gone.
    expect(document.activeElement).toBe(microphone());
  });

  it('leaves the focus where the learner went on while the speech model came', async () => {
    const { setFiles } = setup();
    await setFiles({ state: 'missing', size: MODELS });
    await userEvent.click(microphone());
    save().focus();
    await setFiles({ state: 'ready', size: MODELS });
    expect(document.activeElement).toBe(save());
  });

  it('gives the focus back to the field whose offer was taken', async () => {
    const { setFiles } = setup();
    await setFiles({ state: 'missing', size: MODELS });
    await userEvent.click(microphones()[0] as HTMLElement);
    await userEvent.click(microphones()[1] as HTMLElement);
    const offers = screen.getAllByRole('button', { name: 'Download voice input' });
    await userEvent.click(offers[1] as HTMLElement);
    await setFiles({ state: 'ready', size: MODELS });
    expect(document.activeElement).toBe(microphones()[1]);
  });
});

describe('VoiceModels', () => {
  it('shows how much has come, and can stop', async () => {
    const { voice, setFiles } = setup();
    await setFiles({ state: 'downloading', size: MODELS, received: 12_300_000 });
    const progress = screen.getByRole('progressbar', { name: 'Voice input download' });
    expect(progress.textContent).toBe('34%');
    expect(progress.getAttribute('aria-valuenow')).toBe('34');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel the voice input download' }));
    expect(voice.cancelDownload).toHaveBeenCalledOnce();
  });

  it.each([
    ['connection', 'Could not download. Check your connection and try again.'],
    ['space', 'There is no room on this device. Free some space and try again.'],
  ] as const)('explains a download that failed: %s', async (reason, message) => {
    const { voice, setFiles } = setup();
    await setFiles({ state: 'failed', size: MODELS, reason });
    expect(screen.getByText(message)).toBeTruthy();
    await userEvent.click(
      screen.getByRole('button', { name: 'Try again to download voice input' }),
    );
    expect(voice.download).toHaveBeenCalledOnce();
  });

  it('waits for a connection', async () => {
    const { setFiles, setOnline } = setup();
    await setFiles({ state: 'missing', size: MODELS });
    setOnline(false);
    const download = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Download voice input',
    });
    expect(download.disabled).toBe(true);
    expect(screen.getByText('Downloading needs a connection.')).toBeTruthy();
    setOnline(true);
    expect(download.disabled).toBe(false);
  });

  it('removes them in Settings, where the row itself says that they are ready', async () => {
    const { voice, setFiles } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Remove voice input' }));
    expect(voice.remove).toHaveBeenCalledOnce();

    await setFiles({ state: 'missing', size: MODELS });
    await userEvent.click(screen.getByRole('button', { name: 'Download voice input' }));
    await setFiles({ state: 'ready', size: MODELS });
    expect(screen.getByRole('button', { name: 'Remove voice input' })).toBeTruthy();
    expect(screen.queryByText('Voice input is ready.')).toBeNull();
  });

  it('does not cancel a download that was pressed twice', async () => {
    between = 0;
    const { voice, setFiles } = setup();
    voice.download.mockImplementation(async () => {
      void setFiles({ state: 'downloading', size: MODELS, received: 0 });
      return false;
    });
    await setFiles({ state: 'missing', size: MODELS });
    await userEvent.dblClick(screen.getByRole('button', { name: 'Download voice input' }));
    expect(voice.download).toHaveBeenCalledOnce();
    expect(voice.cancelDownload).not.toHaveBeenCalled();
  });
});
