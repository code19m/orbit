import { screen, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createMemo, createSignal, flush, Show } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import { exportData } from '~/data/export';
import type { Topic } from '~/data/schemas';
import { type SettingsChange, updateSettings } from '~/data/settings';
import type { UserStore } from '~/data/store';
import {
  addTopic,
  countTopicItems,
  deleteTopic,
  renameTopic,
  TopicDeletedError,
  UnfinishedDeleteError,
} from '~/data/topics';
import { LIMITS } from '~/domain/model';
import { DEFAULT_SETTINGS, type Settings as SettingsValue } from '~/domain/settings';
import { ENGLISH } from '~/domain/topics';
import { AppContext, type AppServices, UnsavedError } from '~/features/context';
import type { DevicePrefs, VoiceChoices, VoiceInput } from '~/platform';
import { NOW } from '~/test/cards';
import { noCopies } from '~/test/device';
import { FakeEventSource } from '~/test/fake-events';
import { blurWhenDisabled } from '~/test/focus';
import { renderTest } from '~/test/render';
import { createFakeVoice, noVoice } from '~/test/voice';
import { dismissToast, ToastRegion } from '~/ui';
import { Settings } from './Settings';

vi.mock('~/data/settings', () => ({ updateSettings: vi.fn() }));
vi.mock('~/data/export', () => ({ exportData: vi.fn() }));
vi.mock('~/data/topics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/data/topics')>()),
  addTopic: vi.fn(),
  renameTopic: vi.fn(),
  deleteTopic: vi.fn(),
  countTopicItems: vi.fn(),
}));

// Toasts outlive the region of the test that showed them, and only two show at once. Each test
// dismisses its own, so the next test sees its toasts.
const toasts = vi.hoisted((): number[] => []);
vi.mock('~/ui', async (importOriginal) => {
  const ui = await importOriginal<typeof import('~/ui')>();
  return {
    ...ui,
    showToast: (options: Parameters<typeof ui.showToast>[0]) => {
      const id = ui.showToast(options);
      toasts.push(id);
      return id;
    },
  };
});

interface Write {
  change: SettingsChange;
  /** The server stores it; the listener then reports the new settings, as Firestore's does. */
  land: () => void;
  fail: () => void;
}

/** What Firestore's merged write stores. */
const merge = (settings: SettingsValue, change: SettingsChange): SettingsValue => ({
  ...settings,
  ...change,
  session: { ...settings.session, ...change.session },
  retention: { ...settings.retention, ...change.retention },
});

interface Start {
  settings?: Partial<SettingsValue>;
  /** Writes wait until the test lands or fails them; otherwise they land at once. */
  hold?: boolean;
  /** The settings arrive once this settles, as the first snapshot does. */
  loading?: Promise<void>;
  /** False while the settings are this device's copy. */
  synced?: boolean;
  signOut?: (anyway?: boolean) => Promise<void>;
  /** The voices saved on this device. */
  voices?: Partial<VoiceChoices>;
  /** The topics the learner added; English is always there. */
  topics?: Topic[];
  /** Voice input, where the browser can do it. */
  voiceInput?: VoiceInput;
}

function setup(start: Start = {}) {
  const [settings, setSettings] = createSignal<SettingsValue>({
    ...DEFAULT_SETTINGS,
    ...start.settings,
  });
  const [online, setOnline] = createSignal(true);
  const [synced, setSynced] = createSignal(start.synced ?? true);
  const [open, setOpen] = createSignal(true);
  const [added, setTopics] = createSignal<Topic[]>(start.topics ?? []);
  const topics = createMemo(() => [ENGLISH, ...added()]);
  const [voices, setVoices] = createSignal<VoiceChoices>({
    us: undefined,
    uk: undefined,
    ...start.voices,
  });
  const prefs: DevicePrefs = {
    voices,
    setVoice: vi.fn((accent, uri) => setVoices((current) => ({ ...current, [accent]: uri }))),
  };
  const writes: Write[] = [];
  vi.mocked(updateSettings).mockImplementation(
    (_store, change) =>
      new Promise((resolve, reject) => {
        const write = {
          change,
          land: () => {
            setSettings((current) => merge(current, change));
            resolve();
          },
          fail: () => reject(new Error('unavailable')),
        };
        writes.push(write);
        if (!start.hold) write.land();
      }),
  );
  const signOut = vi.fn(start.signOut ?? (async () => {}));
  const showTheme = vi.fn<AppServices['showTheme']>();
  renderTest(() => {
    const first = createMemo(async () => {
      const value = settings();
      await start.loading;
      return value;
    });
    const app: AppServices = {
      account: () => ({ uid: 'u1', name: 'Kim', email: 'kim@example.com', photoUrl: null }),
      store: {} as UserStore,
      copies: noCopies(),
      now: () => NOW,
      clock: () => NOW,
      online,
      prefs,
      ai: {} as AiClient,
      voice: start.voiceInput ?? noVoice,
      settings: start.loading ? first : settings,
      showTheme,
      topics,
      inbox: () => [],
      practice: {} as AppServices['practice'],
      synced,
      whenSynced: () => true,
      keeps: () => true,
      save: async () => true,
      signOut,
    };
    return (
      <AppContext value={app}>
        <Show when={open()}>
          <Settings />
        </Show>
        <ToastRegion />
      </AppContext>
    );
  });
  /** Leaves the screen, as moving to another one does. */
  const leave = () => {
    setOpen(false);
    flush();
  };
  return {
    writes,
    setSettings,
    setOnline,
    setSynced,
    setTopics,
    leave,
    prefs,
    signOut,
    showTheme,
  };
}

const group = (name: string) => screen.getByRole('region', { name });
const radio = (name: string) => screen.getByRole('radio', { name }) as HTMLInputElement;
const target = (name: string) => screen.getByRole('spinbutton', { name }) as HTMLInputElement;
const aboutMe = () => screen.getByRole('textbox', { name: 'About me' }) as HTMLTextAreaElement;
const languageNames = () =>
  within(screen.getByRole('list', { name: 'Translation languages, in order' }))
    .getAllByRole('listitem')
    .map((row) => row.textContent);

afterEach(() => {
  for (const id of toasts.splice(0)) dismissToast(id);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('Settings: loading', () => {
  it('shows the shape of the groups until the stored settings arrive', async () => {
    let arrive = () => {};
    const { signOut } = setup({
      settings: { theme: 'dark' },
      loading: new Promise<void>((resolve) => (arrive = resolve)),
    });

    expect(screen.getByText('Loading')).toBeTruthy();
    // No control shows a setting yet, so none can be changed from the defaults.
    expect(screen.queryByRole('region', { name: 'Translations' })).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    // Export and Sign out need no settings.
    expect(
      (screen.getByRole('button', { name: 'Export all data' }) as HTMLButtonElement).disabled,
    ).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledOnce();

    arrive();
    expect(await screen.findByRole('region', { name: 'Translations' })).toBeTruthy();
    expect(screen.queryByText('Loading')).toBeNull();
    expect(radio('Dark').checked).toBe(true);
  });

  it('shows what this device kept at once, to change once the stored settings are in', async () => {
    const { writes, setSettings, setSynced } = setup({
      synced: false,
      settings: { translationLanguages: ['ru'] },
      topics: [{ id: 'list-travel', name: 'Travel' }],
    });
    expect(languageNames()).toEqual(['Russian']);
    // A change made from the copy would store the rest of it too, such as an old language.
    const remove = () =>
      screen.getByRole('button', { name: 'Remove Russian' }) as HTMLButtonElement;
    const controls = () => [
      remove(),
      radio('Dark'),
      aboutMe(),
      screen.getByRole('button', { name: 'Delete Travel' }) as HTMLButtonElement,
    ];
    expect(controls().map((control) => control.disabled)).toEqual([true, true, true, true]);

    setSettings({ ...DEFAULT_SETTINGS, translationLanguages: ['ru', 'de'] });
    setSynced(true);
    flush();
    expect(languageNames()).toEqual(['Russian', 'German']);
    expect(controls().map((control) => control.disabled)).toEqual([false, false, false, false]);
    await userEvent.click(remove());
    expect(writes.map((write) => write.change)).toEqual([{ translationLanguages: ['de'] }]);
  });

  it('says what it waits for without a connection, when this device kept nothing', async () => {
    const { setOnline, signOut } = setup({ loading: new Promise(() => {}) });
    setOnline(false);

    expect(await screen.findByText('This needs a connection.')).toBeTruthy();
    expect(screen.queryByText('Loading')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledOnce();
  });
});

describe('Settings: saving', () => {
  it('saves a change at once and says so quietly', async () => {
    setup();

    await userEvent.click(radio('Dark'));

    expect(vi.mocked(updateSettings)).toHaveBeenCalledWith(
      expect.anything(),
      { theme: 'dark' },
      NOW,
    );
    expect(await within(group('Appearance')).findByText('Saved')).toBeTruthy();
    expect(radio('Dark').checked).toBe(true);
    expect(within(group('Practice')).queryByText('Saved')).toBeNull();
  });

  it('shows the stored value again when a save fails', async () => {
    const { writes } = setup({ hold: true });

    await userEvent.click(radio('20'));
    expect(radio('20').checked).toBe(true);
    writes[0]?.fail();

    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(radio('10').checked).toBe(true);
    expect(within(group('Practice')).queryByText('Saved')).toBeNull();
  });

  it('sends quick changes one write at a time, so the last choice is stored', async () => {
    const { writes } = setup({ hold: true });
    const user = userEvent.setup();

    await user.click(radio('5'));
    await user.click(radio('20'));
    await user.click(screen.getByRole('button', { name: 'Increase Recognize' }));
    await user.click(screen.getByRole('button', { name: 'Increase Master' }));
    // The second write waits for the first, and carries every change made meanwhile.
    expect(writes.map((write) => write.change)).toEqual([{ session: { newCards: 5 } }]);
    expect(radio('20').checked).toBe(true);

    writes[0]?.land();
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]?.change).toEqual({
      session: { newCards: 20 },
      retention: { recognize: 0.86, master: 0.93 },
    });
    // The first write's value is stored now, but the newer choice still shows.
    expect(radio('20').checked).toBe(true);
    expect(within(group('Memory targets')).queryByText('Saved')).toBeNull();

    writes[1]?.land();
    expect(await within(group('Memory targets')).findByText('Saved')).toBeTruthy();
    expect(radio('20').checked).toBe(true);
    expect(target('Recognize').value).toBe('86%');
    expect(target('Master').value).toBe('93%');
  });

  it('keeps a newer change when an older write fails', async () => {
    const { writes } = setup({ hold: true });
    const user = userEvent.setup();

    await user.click(radio('5'));
    await user.click(radio('20'));
    writes[0]?.fail();

    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]?.change).toEqual({ session: { newCards: 20 } });
    expect(radio('20').checked).toBe(true);
  });

  it('shows a new theme at once, even while its write waits for an earlier one', async () => {
    const { writes, showTheme } = setup({ hold: true });
    const user = userEvent.setup();
    expect(radio('System').checked).toBe(true);

    await user.click(radio('20'));
    await user.click(radio('Dark'));

    expect(writes).toHaveLength(1);
    expect(showTheme).toHaveBeenLastCalledWith('dark');
    expect(radio('Dark').checked).toBe(true);

    writes[0]?.land();
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    writes[1]?.fail();
    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    // Nothing is shown ahead of the stored theme any more.
    expect(showTheme).toHaveBeenLastCalledWith(undefined);
    expect(radio('System').checked).toBe(true);
  });

  it('keeps showing a theme on its way after the learner leaves Settings', async () => {
    const { writes, showTheme, leave } = setup({ hold: true });
    const user = userEvent.setup();

    await user.click(radio('20'));
    await user.click(radio('Dark'));
    leave();
    expect(showTheme).toHaveBeenLastCalledWith('dark');

    writes[0]?.land();
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(showTheme).toHaveBeenLastCalledWith('dark');
    // Once stored, the stored settings show it.
    writes[1]?.land();
    await vi.waitFor(() => expect(showTheme).toHaveBeenLastCalledWith(undefined));
  });

  it('says a voice is saved at once, even when a write of another group fails', async () => {
    speechWith([voice('daniel', 'en-GB'), voice('google-uk', 'en-GB')]);
    const { writes } = setup({ hold: true });
    const user = userEvent.setup();

    await user.click(radio('20'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'UK voice' }), 'google-uk');
    expect(within(group('Pronunciation')).getByText('Saved')).toBeTruthy();

    writes[0]?.fail();
    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(radio('10').checked).toBe(true);
    expect(within(group('Pronunciation')).getByText('Saved')).toBeTruthy();
  });

  it('takes back "Saved" when a change of the same group fails', async () => {
    speechWith([voice('daniel', 'en-GB'), voice('google-uk', 'en-GB')]);
    const { writes } = setup({ hold: true });
    const user = userEvent.setup();

    await user.click(radio('UK'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'UK voice' }), 'google-uk');
    expect(within(group('Pronunciation')).getByText('Saved')).toBeTruthy();

    writes[0]?.fail();
    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(radio('US').checked).toBe(true);
    expect(within(group('Pronunciation')).queryByText('Saved')).toBeNull();
  });
});

describe('Settings: translations', () => {
  it('adds a language at the end, up to three', async () => {
    setup();
    const user = userEvent.setup();
    const add = screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);

    await user.selectOptions(screen.getByRole('combobox', { name: 'Add a language' }), 'German');
    await user.click(add);

    expect(vi.mocked(updateSettings)).toHaveBeenCalledWith(
      expect.anything(),
      { translationLanguages: ['uz', 'ru', 'de'] },
      NOW,
    );
    expect(languageNames()).toEqual(['Uzbek (Latin script)', 'Russian', 'German']);
    // The list is full: the picker goes, and the group's hint says why.
    expect(screen.queryByRole('combobox', { name: 'Add a language' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'About Translations', description: /^Up to 3 languages/ }),
    ).toBeTruthy();
    // The picker is gone, so focus moves to the new row.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Move German up' }));
  });

  it('reorders from the keyboard, and focus follows the moved language', async () => {
    setup();
    const user = userEvent.setup();
    const up = screen.getByRole('button', { name: 'Move Russian up' }) as HTMLButtonElement;
    const down = screen.getByRole('button', { name: 'Move Russian down' }) as HTMLButtonElement;
    expect(down.disabled).toBe(true);

    up.focus();
    await user.keyboard('{Enter}');

    expect(vi.mocked(updateSettings)).toHaveBeenLastCalledWith(
      expect.anything(),
      { translationLanguages: ['ru', 'uz'] },
      NOW,
    );
    expect(languageNames()).toEqual(['Russian', 'Uzbek (Latin script)']);
    // Russian is first now, so Move up is disabled and focus is on Move down.
    expect(up.disabled).toBe(true);
    expect(document.activeElement).toBe(down);

    await user.keyboard('{Enter}');
    expect(languageNames()).toEqual(['Uzbek (Latin script)', 'Russian']);
    expect(document.activeElement).toBe(up);
  });

  it('removes languages down to none; focus moves to the next row, else the picker', async () => {
    setup({ settings: { translationLanguages: ['uz', 'ru', 'de'] } });
    const user = userEvent.setup();
    const picker = () => screen.getByRole('combobox', { name: 'Add a language' });

    // No row follows the last one, so focus moves on to the picker, which shows again.
    await user.click(screen.getByRole('button', { name: 'Remove German' }));
    expect(languageNames()).toEqual(['Uzbek (Latin script)', 'Russian']);
    expect(document.activeElement).toBe(picker());

    await user.click(screen.getByRole('button', { name: 'Remove Uzbek (Latin script)' }));
    expect(languageNames()).toEqual(['Russian']);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove Russian' }));

    await user.keyboard('{Enter}');
    expect(vi.mocked(updateSettings)).toHaveBeenLastCalledWith(
      expect.anything(),
      { translationLanguages: [] },
      NOW,
    );
    expect(screen.getByText('No languages. New drafts will have no translations.')).toBeTruthy();
    expect(document.activeElement).toBe(picker());
  });
});

describe('Settings: About me', () => {
  // Fake timers stand in for the pause in typing; userEvent then must not wait between keys.
  const typing = () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    return userEvent.setup({ delay: null });
  };
  const pause = () => vi.advanceTimersByTimeAsync(1000);

  it('saves after a pause in typing and when the learner leaves the field', async () => {
    const user = typing();
    const { setSettings } = setup({ settings: { aboutMe: 'I am a developer.' } });

    await user.type(aboutMe(), ' I live in Tashkent.');
    expect(vi.mocked(updateSettings)).not.toHaveBeenCalled();
    await pause();
    expect(vi.mocked(updateSettings)).toHaveBeenLastCalledWith(
      expect.anything(),
      { aboutMe: 'I am a developer. I live in Tashkent.' },
      NOW,
    );

    await user.type(aboutMe(), ' I like football.');
    await user.tab();
    expect(vi.mocked(updateSettings)).toHaveBeenLastCalledWith(
      expect.anything(),
      { aboutMe: 'I am a developer. I live in Tashkent. I like football.' },
      NOW,
    );
    await pause();
    expect(vi.mocked(updateSettings)).toHaveBeenCalledTimes(2);

    // With nothing unsaved, a change from another device shows.
    setSettings((current) => ({ ...current, aboutMe: 'Written on the phone.' }));
    flush();
    expect(aboutMe().value).toBe('Written on the phone.');
  });

  it('keeps words typed while a save is on its way', async () => {
    const user = typing();
    const { writes } = setup({ hold: true });

    await user.type(aboutMe(), 'I write code');
    await pause();
    expect(writes.map((write) => write.change)).toEqual([{ aboutMe: 'I write code' }]);

    await user.type(aboutMe(), ' in Go');
    writes[0]?.land();
    await vi.advanceTimersByTimeAsync(0);
    expect(aboutMe().value).toBe('I write code in Go');

    await pause();
    expect(writes.map((write) => write.change)).toEqual([
      { aboutMe: 'I write code' },
      { aboutMe: 'I write code in Go' },
    ]);
  });

  it('saves the words when the learner leaves the screen during a pause', async () => {
    const user = typing();
    const { leave } = setup();

    await user.type(aboutMe(), 'I write code');
    leave();

    expect(vi.mocked(updateSettings)).toHaveBeenCalledWith(
      expect.anything(),
      { aboutMe: 'I write code' },
      NOW,
    );
  });

  it('saves words left unsaved by a lost connection once it returns', async () => {
    const user = typing();
    const { setOnline } = setup();

    await user.type(aboutMe(), 'I write code');
    setOnline(false);
    await pause();
    expect(vi.mocked(updateSettings)).not.toHaveBeenCalled();
    expect(aboutMe().value).toBe('I write code');

    setOnline(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.mocked(updateSettings)).toHaveBeenCalledWith(
      expect.anything(),
      { aboutMe: 'I write code' },
      NOW,
    );
  });

  it('keeps the words when the save fails, and saves them on the next pause', async () => {
    const user = typing();
    const { writes } = setup({ hold: true });

    await user.type(aboutMe(), 'I write code');
    await pause();
    writes[0]?.fail();
    await vi.advanceTimersByTimeAsync(0);
    expect(aboutMe().value).toBe('I write code');

    await user.type(aboutMe(), '.');
    await pause();
    expect(writes[1]?.change).toEqual({ aboutMe: 'I write code.' });
  });

  it('saves words typed back to the stored text while another text is on its way', async () => {
    const user = typing();
    const { writes } = setup({ hold: true, settings: { aboutMe: 'Hi' } });

    await user.type(aboutMe(), '!');
    await pause();
    await user.type(aboutMe(), '{Backspace}');
    await pause();
    writes[0]?.land();
    await vi.advanceTimersByTimeAsync(0);
    // The older text is stored now; it does not replace the newer one on its way.
    expect(aboutMe().value).toBe('Hi');
    writes[1]?.land();
    await vi.advanceTimersByTimeAsync(0);

    expect(writes.map((write) => write.change)).toEqual([{ aboutMe: 'Hi!' }, { aboutMe: 'Hi' }]);
    expect(aboutMe().value).toBe('Hi');
  });

  it('saves the words of a failed save when the learner leaves the screen', async () => {
    const user = typing();
    const { writes, leave } = setup({ hold: true });

    await user.type(aboutMe(), 'I write code');
    await pause();
    writes[0]?.fail();
    await vi.advanceTimersByTimeAsync(0);
    leave();

    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]?.change).toEqual({ aboutMe: 'I write code' });
  });

  it('does not send the text on its way again when the learner leaves the field', async () => {
    const user = typing();
    const { writes } = setup({ hold: true });

    await user.type(aboutMe(), 'I write code');
    await pause();
    await user.tab();
    writes[0]?.land();
    await vi.advanceTimersByTimeAsync(0);

    expect(writes.map((write) => write.change)).toEqual([{ aboutMe: 'I write code' }]);
  });
});

describe('Settings: memory targets', () => {
  it('steps a target by one percent', async () => {
    setup({ settings: { retention: { recognize: 0.85, master: 0.97 } } });

    await userEvent.click(screen.getByRole('button', { name: 'Increase Recognize' }));

    expect(vi.mocked(updateSettings)).toHaveBeenCalledWith(
      expect.anything(),
      { retention: { recognize: 0.86 } },
      NOW,
    );
    expect((screen.getByRole('spinbutton', { name: 'Recognize' }) as HTMLInputElement).value).toBe(
      '86%',
    );
    // The highest target the scheduler accepts.
    const raise = screen.getByRole('button', { name: 'Increase Master' }) as HTMLButtonElement;
    expect(raise.disabled).toBe(true);
  });

  it('shows the stored target again when its save fails', async () => {
    const { writes } = setup({ hold: true });
    const spin = screen.getByRole('spinbutton', { name: 'Recognize' }) as HTMLInputElement;
    expect(spin.value).toBe('85%');

    await userEvent.click(screen.getByRole('button', { name: 'Increase Recognize' }));
    expect(spin.value).toBe('86%');
    writes[0]?.fail();

    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    await vi.waitFor(() => expect(spin.value).toBe('85%'));
  });
});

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

class FakeSynth extends FakeEventSource<{ voiceschanged: undefined }> {
  spoken: FakeUtterance[] = [];
  failure: SpeechSynthesisErrorCode | null = null;

  constructor(public voices: SpeechSynthesisVoice[]) {
    super();
  }
  getVoices() {
    return this.voices;
  }
  cancel() {}
  speak(utterance: FakeUtterance) {
    this.spoken.push(utterance);
    queueMicrotask(() => {
      if (this.failure) utterance.emit('error', { error: this.failure });
      else utterance.emit('end', undefined);
    });
  }
}

/** A browser with speech synthesis and these voices. */
function speechWith(voices: SpeechSynthesisVoice[]) {
  const synth = new FakeSynth(voices);
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  return synth;
}

describe('Settings: pronunciation', () => {
  /** The accents this device has no voice for, by the label of their row. */
  const missing = () =>
    screen
      .queryAllByText('None on this device')
      .map((value) => value.parentElement?.querySelector('span')?.textContent);

  it('chooses a voice on this device and plays a sample with it', async () => {
    const synth = speechWith([
      voice('samantha', 'en-US'),
      voice('daniel', 'en-GB'),
      voice('google-uk', 'en-GB'),
    ]);
    const { prefs } = setup({ settings: { speechRate: 0.8 } });
    const user = userEvent.setup();
    const ukVoice = screen.getByRole('combobox', { name: 'UK voice' }) as HTMLSelectElement;
    expect(ukVoice.value).toBe('daniel');

    await user.selectOptions(ukVoice, 'google-uk');
    expect(prefs.setVoice).toHaveBeenCalledWith('uk', 'google-uk');
    expect(within(group('Pronunciation')).getByText('Saved')).toBeTruthy();
    expect(vi.mocked(updateSettings)).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Play a sample of the UK voice' }));
    const sample = synth.spoken.at(-1);
    expect(sample?.lang).toBe('en-GB');
    expect(sample?.voice?.voiceURI).toBe('google-uk');
    expect(sample?.rate).toBe(0.8);

    synth.failure = 'synthesis-failed';
    await user.click(screen.getByRole('button', { name: 'Play a sample of the US voice' }));
    expect(await screen.findByText('Could not play the sample. Try another voice.')).toBeTruthy();
  });

  it('keeps showing the saved voice when the device lists its voices again', () => {
    const synth = speechWith([voice('daniel', 'en-GB'), voice('google-uk', 'en-GB')]);
    setup({ voices: { uk: 'google-uk' } });
    const ukVoice = screen.getByRole('combobox', { name: 'UK voice' }) as HTMLSelectElement;
    expect(ukVoice.value).toBe('google-uk');

    synth.voices = [
      voice('arthur', 'en-GB'),
      voice('daniel', 'en-GB'),
      voice('google-uk', 'en-GB'),
    ];
    synth.emit('voiceschanged', undefined);
    flush();

    expect(ukVoice.value).toBe('google-uk');
    expect([...ukVoice.options].map((option) => option.value)).toEqual([
      'arthur',
      'daniel',
      'google-uk',
    ]);
  });

  it('waits for the device to list its voices before saying an accent has none', () => {
    const synth = speechWith([]);
    setup();
    expect(missing()).toEqual([]);

    synth.voices = [voice('samantha', 'en-US')];
    synth.emit('voiceschanged', undefined);
    flush();

    expect(screen.getByRole('combobox', { name: 'US voice' })).toBeTruthy();
    expect(missing()).toEqual(['UK voice']);
  });

  it('says the device has no voices once it has had time to list them', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    speechWith([]);
    setup();

    await vi.advanceTimersByTimeAsync(1999);
    expect(missing()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(missing()).toEqual(['US voice', 'UK voice']);
  });

  it('explains an accent the device has no voice for', () => {
    speechWith([voice('samantha', 'en-US')]);
    setup();

    expect(screen.getByRole('combobox', { name: 'US voice' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'UK voice' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Play a sample of the UK voice' })).toBeNull();
    expect(missing()).toEqual(['UK voice']);
    expect(
      screen.getByRole('button', {
        name: 'About UK voice',
        description: "You can add a voice in the device's speech settings.",
      }),
    ).toBeTruthy();
  });

  it('hides voices, speed and samples when the browser cannot speak', () => {
    setup();

    expect(screen.getByText('This browser cannot play words aloud.')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'US voice' })).toBeNull();
    expect(screen.queryByRole('spinbutton', { name: 'Speed' })).toBeNull();
    // The accent is the account's choice, so it stays.
    expect(radio('UK')).toBeTruthy();
  });
});

describe('Settings: voice input', () => {
  it('names the languages it hears, and has the speech model for them', async () => {
    const { voice, setFiles } = createFakeVoice();
    const { setSettings } = setup({ voiceInput: voice });
    const row = within(group('Voice input'));
    expect(row.getByText('English, Uzbek, Russian')).toBeTruthy();
    expect(row.getByRole('button', { name: 'Remove voice input' })).toBeTruthy();

    setSettings((current) => ({ ...current, translationLanguages: ['de'] }));
    await setFiles({ state: 'missing', size: 65_600_000 });
    expect(row.getByText('English, German')).toBeTruthy();
    expect(row.getByText('66 MB')).toBeTruthy();
    await userEvent.click(row.getByRole('button', { name: 'Download voice input' }));
    expect(voice.download).toHaveBeenCalledOnce();
  });

  it('has the licences of the engine, which the app must come with', () => {
    setup({ voiceInput: createFakeVoice().voice });
    const licences = within(group('Voice input')).getByRole('link', { name: 'Licences' });
    expect(licences.getAttribute('href')).toMatch(/LICENSE.*\.txt/);
  });

  it('says so where the browser cannot do it', () => {
    setup();
    const row = within(group('Voice input'));
    expect(row.getByText('Not supported by this browser')).toBeTruthy();
    expect(row.queryByRole('button', { name: /voice input$/ })).toBeNull();
    // The app comes with the engine all the same.
    expect(row.getByRole('link', { name: 'Licences' })).toBeTruthy();
  });
});

describe('Settings: topics', () => {
  const TRAVEL: Topic = { id: 'list-travel', name: 'Travel' };
  const UZBEK: Topic = { id: 'list-uz', name: 'O‘zbek' };
  const WORK: Topic = { id: 'list-work', name: 'Work' };
  const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
  // Hidden too: an open sheet hides the page from screen readers.
  const topicList = () => screen.getByRole('list', { name: 'Your topics', hidden: true });
  const topicNames = () =>
    within(topicList())
      .getAllByRole('listitem', { hidden: true })
      .map((row) => row.firstElementChild?.textContent);

  const newTopic = () => screen.getByRole('textbox', { name: 'New topic' }) as HTMLInputElement;

  function deferred() {
    let settle = () => {};
    let fail = (_error: unknown) => {};
    const promise = new Promise<void>((resolve, reject) => {
      settle = resolve;
      fail = reject;
    });
    return { promise, settle, fail };
  }

  beforeEach(() => {
    vi.mocked(addTopic).mockResolvedValue();
    vi.mocked(countTopicItems).mockResolvedValue(12);
    vi.mocked(renameTopic).mockResolvedValue();
  });

  it('lists English, which stays as it is, then the topics that can be changed', () => {
    const { setTopics } = setup();
    expect(topicNames()).toEqual(['English']);
    expect(within(topicList()).getByText('Words and grammar')).toBeTruthy();
    expect(within(topicList()).queryByRole('button')).toBeNull();

    setTopics([TRAVEL, WORK]);
    flush();

    expect(topicNames()).toEqual(['English', 'Travel', 'Work']);
    expect(button('Rename Travel').disabled).toBe(false);
    expect(button('Delete Work').disabled).toBe(false);
  });

  it('adds a topic, says "Saved", and is ready for the next one', async () => {
    blurWhenDisabled();
    const { setOnline } = setup({ topics: [TRAVEL] });
    const field = newTopic();
    const add = button('Add topic');
    expect(add.disabled).toBe(true);

    vi.mocked(addTopic).mockRejectedValueOnce(new Error('unavailable'));
    await userEvent.type(field, 'Databases');
    await userEvent.click(add);
    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(field.value).toBe('Databases');

    // Pressed twice before the screen updates, it is still added once.
    add.click();
    add.click();
    await vi.waitFor(() => expect(field.value).toBe(''));
    expect(vi.mocked(addTopic).mock.calls).toEqual([
      [expect.anything(), 'Databases', NOW],
      [expect.anything(), 'Databases', NOW],
    ]);
    expect(within(group('Topics')).getByText('Saved')).toBeTruthy();
    expect(document.activeElement).toBe(field);

    setOnline(false);
    flush();
    await userEvent.type(field, 'Networks{Enter}');
    expect(add.disabled).toBe(true);
    expect(vi.mocked(addTopic)).toHaveBeenCalledTimes(2);
  });

  it('keeps words typed while a topic is saved for the next one', async () => {
    setup();
    const write = deferred();
    vi.mocked(addTopic).mockReturnValueOnce(write.promise);
    await userEvent.type(newTopic(), 'Databases{Enter}');
    await userEvent.type(newTopic(), ' and more');
    write.settle();

    expect(await within(group('Topics')).findByText('Saved')).toBeTruthy();
    expect(newTopic().value).toBe('Databases and more');
  });

  it('refuses a new topic that is on the list already, or one too many', async () => {
    const { setTopics } = setup({ topics: [UZBEK] });
    const refused = async (name: string) => {
      await userEvent.clear(newTopic());
      expect(within(group('Topics')).queryByRole('alert')).toBeNull();
      await userEvent.type(newTopic(), `${name}{Enter}`);
      return (await within(group('Topics')).findByRole('alert')).textContent;
    };

    expect(await refused("o'zbek")).toBe('You already have the topic O‘zbek.');
    expect(await refused('ENGLISH')).toBe('You already have the topic English.');

    setTopics(
      Array.from({ length: LIMITS.topics - 1 }, (_, n) => ({
        id: `list-${n}`,
        name: `Topic ${n}`,
      })),
    );
    flush();
    expect(await refused('Databases')).toBe(
      'You can have up to 20 topics. Delete one to add another.',
    );
    expect(vi.mocked(addTopic)).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(newTopic());

    // Its reason is gone once the learner deletes one, and so is the message.
    setTopics([TRAVEL]);
    flush();
    expect(within(group('Topics')).queryByRole('alert')).toBeNull();
    expect(newTopic().value).toBe('Databases');
  });

  it('renames a topic, keeps the sheet when the save fails, and says "Saved"', async () => {
    setup({ topics: [TRAVEL, WORK] });
    await userEvent.click(button('Rename Travel'));
    const sheet = await screen.findByRole('dialog', { name: 'Rename topic' });
    const field = within(sheet).getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
    await vi.waitFor(() => expect(document.activeElement).toBe(field));
    expect(field.value).toBe('Travel');

    vi.mocked(renameTopic).mockRejectedValueOnce(new Error('unavailable'));
    await userEvent.clear(field);
    await userEvent.type(field, '  Trips  {Enter}');
    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Rename topic' })).toBeTruthy();
    expect(field.value).toBe('  Trips  ');

    await userEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(vi.mocked(renameTopic)).toHaveBeenLastCalledWith(
      expect.anything(),
      'list-travel',
      'Trips',
    );
    expect(vi.mocked(renameTopic)).toHaveBeenCalledTimes(2);
    expect(within(group('Topics')).getByText('Saved')).toBeTruthy();
    expect(document.activeElement).toBe(button('Rename Travel'));
  });

  it('refuses a name another topic has, whatever its case or apostrophe', async () => {
    setup({ topics: [TRAVEL, UZBEK] });
    await userEvent.click(button('Rename Travel'));
    const sheet = await screen.findByRole('dialog', { name: 'Rename topic' });
    const field = within(sheet).getByRole('textbox', { name: 'Name' });

    await userEvent.clear(field);
    await userEvent.type(field, "O'ZBEK{Enter}");

    expect((await within(sheet).findByRole('alert')).textContent).toBe(
      'You already have the topic O‘zbek.',
    );
    expect(vi.mocked(renameTopic)).not.toHaveBeenCalled();

    // The same topic in other capital letters is a rename.
    await userEvent.clear(field);
    expect(within(sheet).queryByRole('alert')).toBeNull();
    await userEvent.type(field, 'TRAVEL{Enter}');
    expect(vi.mocked(renameTopic)).toHaveBeenCalledWith(expect.anything(), 'list-travel', 'TRAVEL');
  });

  it('keeps the sheet of another topic open when an earlier rename is stored', async () => {
    setup({ topics: [TRAVEL, WORK] });
    const write = deferred();
    vi.mocked(renameTopic).mockReturnValueOnce(write.promise);
    await userEvent.click(button('Rename Travel'));
    const sheet = await screen.findByRole('dialog', { name: 'Rename topic' });
    const field = within(sheet).getByRole('textbox', { name: 'Name' });
    await vi.waitFor(() => expect(document.activeElement).toBe(field));
    await userEvent.type(field, 's{Enter}');
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await userEvent.click(button('Rename Work'));
    const next = await screen.findByRole('dialog', { name: 'Rename topic' });
    write.settle();

    // Hidden: the open sheet hides the page from screen readers.
    const topics = screen.getByRole('region', { name: 'Topics', hidden: true });
    expect(await within(topics).findByText('Saved')).toBeTruthy();
    // A closing sheet turns inert at once.
    expect(next.hasAttribute('inert')).toBe(false);
    expect((within(next).getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe(
      'Work',
    );
  });

  it('closes a sheet whose topic was deleted on another device, and keeps focus in the list', async () => {
    const { setTopics } = setup({ topics: [TRAVEL, WORK] });
    await userEvent.click(button('Rename Travel'));
    const sheet = await screen.findByRole('dialog', { name: 'Rename topic' });
    const field = within(sheet).getByRole('textbox', { name: 'Name' });
    await vi.waitFor(() => expect(document.activeElement).toBe(field));

    // A rename that reaches the server after the delete stores nothing and says nothing.
    vi.mocked(renameTopic).mockRejectedValueOnce(new TopicDeletedError());
    await userEvent.type(field, 's{Enter}');
    expect(vi.mocked(renameTopic)).toHaveBeenCalledOnce();
    setTopics([WORK]);

    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(topicList()));
    expect(screen.queryByText('Could not save. Try again.')).toBeNull();

    // The delete sheet too.
    await userEvent.click(button('Delete Work'));
    const ask = await screen.findByRole('dialog', { name: 'Delete the topic Work?' });
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(within(ask).getByRole('button', { name: 'Cancel' })),
    );
    setTopics([]);

    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(topicList()));
  });

  it('says what a delete does when the items cannot be counted', async () => {
    setup({ topics: [TRAVEL] });
    vi.mocked(countTopicItems).mockRejectedValueOnce(new Error('unavailable'));
    await userEvent.click(button('Delete Travel'));
    const sheet = await screen.findByRole('dialog', { name: 'Delete the topic Travel?' });
    expect(
      await within(sheet).findByText('Its items lose this topic. Their cards stay.'),
    ).toBeTruthy();
  });

  it('says in each sheet why it cannot save or delete without a connection', async () => {
    const { setOnline } = setup({ topics: [TRAVEL] });
    const reason = (control: HTMLElement) =>
      document.getElementById(control.getAttribute('aria-describedby') ?? '')?.textContent;

    await userEvent.click(button('Rename Travel'));
    const rename = await screen.findByRole('dialog', { name: 'Rename topic' });
    setOnline(false);
    flush();
    const save = within(rename).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(reason(save)).toBe('Saving needs a connection.');
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    setOnline(true);
    flush();
    await userEvent.click(button('Delete Travel'));
    const ask = await screen.findByRole('dialog', { name: 'Delete the topic Travel?' });
    setOnline(false);
    flush();
    const confirm = within(ask).getByRole('button', { name: 'Delete topic' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(reason(confirm)).toBe('Deleting needs a connection.');
  });

  it('asks before deleting, shows how far it is, then moves focus to the next topic', async () => {
    const { setTopics } = setup({ topics: [TRAVEL, WORK] });
    const write = deferred();
    let report: ((done: number, total: number) => void) | undefined;
    vi.mocked(deleteTopic).mockImplementationOnce((_store, _topicId, onProgress) => {
      report = onProgress;
      return write.promise;
    });

    await userEvent.click(button('Delete Travel'));
    const sheet = await screen.findByRole('dialog', { name: 'Delete the topic Travel?' });
    expect(
      await within(sheet).findByText('12 items lose this topic. Their cards stay.'),
    ).toBeTruthy();
    expect(vi.mocked(countTopicItems)).toHaveBeenCalledWith(expect.anything(), 'list-travel');
    // It starts on Cancel, the choice that changes nothing.
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(within(sheet).getByRole('button', { name: 'Cancel' })),
    );

    await userEvent.click(within(sheet).getByRole('button', { name: 'Delete topic' }));
    expect(vi.mocked(deleteTopic)).toHaveBeenCalledWith(
      expect.anything(),
      'list-travel',
      expect.any(Function),
    );
    report?.(0, 45);
    report?.(15, 45);
    flush();
    expect(within(sheet).getByRole('status').textContent).toBe('Removed from 15 of 45 items.');

    // The topic goes last; then the write is confirmed.
    setTopics([WORK]);
    write.settle();

    expect(await screen.findByText('Topic deleted.')).toBeTruthy();
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(topicNames()).toEqual(['English', 'Work']);
    await vi.waitFor(() => expect(document.activeElement).toBe(button('Delete Work')));

    // After the last one, focus goes to the list: English cannot be deleted.
    vi.mocked(deleteTopic).mockImplementationOnce(async () => {
      setTopics([]);
    });
    await userEvent.click(button('Delete Work'));
    const last = await screen.findByRole('dialog', { name: 'Delete the topic Work?' });
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(within(last).getByRole('button', { name: 'Cancel' })),
    );
    await userEvent.click(within(last).getByRole('button', { name: 'Delete topic' }));
    await vi.waitFor(() => expect(document.activeElement).toBe(topicList()));
  });

  it('keeps a topic that is not fully deleted, and counts its items again', async () => {
    setup({ topics: [TRAVEL] });
    vi.mocked(countTopicItems).mockResolvedValueOnce(12).mockResolvedValueOnce(7);
    vi.mocked(deleteTopic).mockRejectedValueOnce(
      new UnfinishedDeleteError({ cause: new Error('permission-denied') }),
    );
    await userEvent.click(button('Delete Travel'));
    const sheet = await screen.findByRole('dialog', { name: 'Delete the topic Travel?' });
    await within(sheet).findByText('12 items lose this topic. Their cards stay.');

    await userEvent.click(within(sheet).getByRole('button', { name: 'Delete topic' }));

    expect(
      await screen.findByText('The topic is not fully deleted. Delete it again to finish.'),
    ).toBeTruthy();
    expect(
      await within(sheet).findByText('7 items lose this topic. Their cards stay.'),
    ).toBeTruthy();

    vi.mocked(deleteTopic).mockRejectedValueOnce(new Error('unavailable'));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Delete topic' }));
    expect(await screen.findByText('Could not delete the topic. Try again.')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Delete the topic Travel?' })).toBeTruthy();
    expect(topicNames()).toEqual(['English', 'Travel']);
  });

  it('deletes once, however quickly Delete is pressed again', async () => {
    setup({ topics: [TRAVEL] });
    vi.mocked(deleteTopic).mockReturnValueOnce(new Promise(() => {}));
    await userEvent.click(button('Delete Travel'));
    const sheet = await screen.findByRole('dialog', { name: 'Delete the topic Travel?' });
    const confirm = within(sheet).getByRole('button', { name: 'Delete topic' });

    // Two presses before the screen updates: the button is not busy yet.
    confirm.click();
    confirm.click();

    expect(vi.mocked(deleteTopic)).toHaveBeenCalledOnce();
  });
});

describe('Settings: offline', () => {
  it('disables what saves or exports and says why; voices still work', async () => {
    speechWith([voice('samantha', 'en-US'), voice('alex', 'en-US')]);
    const { setOnline, prefs } = setup({
      topics: [{ id: 'list-travel', name: 'Travel' }],
    });
    setOnline(false);
    flush();

    // Said once on screen; each group repeats its reason for screen readers only.
    const shown = (text: string) =>
      screen.queryAllByText(text).filter((node) => !node.classList.contains('visually-hidden'));
    expect(shown('Saving and exporting need a connection.')).toHaveLength(1);
    expect(shown('Saving needs a connection.')).toEqual([]);
    expect(shown('Exporting needs a connection.')).toEqual([]);
    for (const title of [
      'Translations',
      'About me',
      'Practice',
      'Memory targets',
      'Pronunciation',
      'Appearance',
      'Topics',
    ]) {
      expect(within(group(title)).getByText('Saving needs a connection.')).toBeTruthy();
    }
    expect(within(group('Your data')).getByText('Exporting needs a connection.')).toBeTruthy();
    expect(within(group('Account')).queryByText(/needs a connection/)).toBeNull();
    expect(radio('Dark').disabled).toBe(true);
    expect(radio('UK').disabled).toBe(true);
    expect(aboutMe().disabled).toBe(true);
    expect(
      (screen.getByRole('combobox', { name: 'Add a language' }) as HTMLSelectElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Remove Russian' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      screen.getByRole('spinbutton', { name: 'Recognize' }).getAttribute('aria-disabled'),
    ).toBe('true');
    expect(
      (screen.getByRole('button', { name: 'Export all data' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Rename Travel' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Delete Travel' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((screen.getByRole('button', { name: 'Sign out' }) as HTMLButtonElement).disabled).toBe(
      false,
    );

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'US voice' }), 'alex');
    expect(prefs.setVoice).toHaveBeenCalledWith('us', 'alex');
  });
});

describe('Settings: your data and account', () => {
  // jsdom has no object URLs.
  beforeEach(() => {
    URL.createObjectURL = vi.fn();
    URL.revokeObjectURL = vi.fn();
  });

  it('downloads all data as a dated JSON file', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const data = {
      app: 'orbit',
      version: 1,
      exportedAt: NOW,
      items: [{ id: 'a', text: 'regard' }],
    };
    vi.mocked(exportData).mockResolvedValue(
      data as unknown as Awaited<ReturnType<typeof exportData>>,
    );
    vi.mocked(URL.createObjectURL).mockReturnValue('blob:orbit-export');
    const saved: { name: string; href: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push({ name: this.download, href: this.href });
    });
    setup();

    await userEvent
      .setup({ delay: null })
      .click(screen.getByRole('button', { name: 'Export all data' }));
    await vi.advanceTimersByTimeAsync(0);

    expect(vi.mocked(exportData)).toHaveBeenCalledWith(expect.anything(), NOW);
    expect(saved).toEqual([{ name: 'orbit-export-2026-12-05.json', href: 'blob:orbit-export' }]);
    const blob = vi.mocked(URL.createObjectURL).mock.calls[0]?.[0] as Blob;
    expect(blob.type).toBe('application/json');
    expect(JSON.parse(await blob.text())).toEqual({ ...data, exportedAt: NOW.toISOString() });
    expect(document.querySelector('a[download]')).toBeNull();

    // The file's address is released once the browser has had time to read it.
    expect(vi.mocked(URL.revokeObjectURL)).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(vi.mocked(URL.revokeObjectURL)).toHaveBeenCalledWith('blob:orbit-export');
  });

  it('says when the export fails', async () => {
    vi.mocked(exportData).mockRejectedValue(new Error('unavailable'));
    setup();

    await userEvent.click(screen.getByRole('button', { name: 'Export all data' }));

    expect(await screen.findByText('Could not export your data. Try again.')).toBeTruthy();
    expect(vi.mocked(URL.createObjectURL)).not.toHaveBeenCalled();
  });

  it('says what the AI is sent, which is not the voice', () => {
    setup();
    expect(
      screen.getByText('What you capture, About me, your questions, practice sentences'),
    ).toBeTruthy();
  });

  it('shows the account, and says when signing out fails', async () => {
    const { signOut } = setup({ signOut: () => Promise.reject(new Error('network')) });
    expect(within(group('Account')).getByText('kim@example.com')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(signOut).toHaveBeenCalledOnce();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not sign out. Try again in a moment.',
    );
  });

  it('asks before signing out loses changes that are not saved yet', async () => {
    const { signOut } = setup({
      signOut: (anyway) => (anyway ? Promise.resolve() : Promise.reject(new UnsavedError(3))),
    });
    const signOutButton = screen.getByRole('button', { name: 'Sign out' });
    await userEvent.click(signOutButton);

    const sheet = await screen.findByRole('dialog', { name: 'Sign out and lose 3 changes?' });
    expect(
      within(sheet).getByText('They are not saved yet. Orbit saves them when you are back online.'),
    ).toBeTruthy();
    // Nothing failed: the learner decides, starting on the choice that loses nothing.
    expect(screen.queryByRole('alert')).toBeNull();
    const cancel = within(sheet).getByRole('button', { name: 'Cancel' });
    await vi.waitFor(() => expect(document.activeElement).toBe(cancel));
    await userEvent.click(cancel);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(signOut.mock.calls).toEqual([[false]]);

    await userEvent.click(signOutButton);
    const again = await screen.findByRole('dialog', { name: 'Sign out and lose 3 changes?' });
    await userEvent.click(within(again).getByRole('button', { name: 'Sign out' }));
    expect(signOut).toHaveBeenLastCalledWith(true);
  });

  it('closes the question and says so when signing out fails then', async () => {
    setup({
      signOut: (anyway) => Promise.reject(anyway ? new Error('broken') : new UnsavedError(1)),
    });
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    const sheet = await screen.findByRole('dialog', { name: 'Sign out and lose 1 change?' });
    expect(
      within(sheet).getByText('It is not saved yet. Orbit saves it when you are back online.'),
    ).toBeTruthy();

    await userEvent.click(within(sheet).getByRole('button', { name: 'Sign out' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not sign out. Try again in a moment.',
    );
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
