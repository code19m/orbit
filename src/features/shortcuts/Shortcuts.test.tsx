import { createRouter, memoryHistory } from '@solidjs/router';
import { screen, waitFor, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createMemo, createSignal, Loading, Show } from 'solid-js';
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import { cardsAhead, newCardsStream } from '~/data/cards';
import type { UserStore } from '~/data/store';
import { createSchedulers } from '~/domain/scheduler';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { AppContext, type AppServices } from '~/features/context';
import { Today } from '~/features/today';
import type { DevicePrefs, VoiceInput } from '~/platform';
import { card, NOW } from '~/test/cards';
import { noCopies, noItems } from '~/test/device';
import { renderTest } from '~/test/render';
import { createFakeVoice, noVoice } from '~/test/voice';
import { Shortcuts } from './Shortcuts';

vi.mock('~/data/cards', () => ({ cardsAhead: vi.fn(), newCardsStream: vi.fn() }));
vi.mock('~/data/items', () => ({ captureItem: vi.fn(), removeItem: vi.fn() }));

const schedulers = createSchedulers();
beforeAll(() => schedulers.ready());

/**
 * The app with Today, which has a session to start. The shortcuts start once Today listens
 * for its own keys, so Today's listener comes first, as after moving back to Today.
 */
async function setup({ voice = noVoice }: { voice?: VoiceInput } = {}) {
  const onCapture = vi.fn();
  const [listening, setListening] = createSignal(false);
  const history = memoryHistory('/');
  const screenOf = (name: string) => () => <p>{name} screen</p>;
  const Router = createRouter({
    history,
    routes: [
      { path: '/', component: Today },
      { path: '/inbox', component: screenOf('Inbox') },
      { path: '/library', component: screenOf('Library') },
      { path: '/settings', component: screenOf('Settings') },
      { path: '/practice', component: screenOf('Practice') },
    ],
  });
  renderTest(() => {
    const app: AppServices = {
      account: () => ({ uid: 'u1', name: 'Kim', email: null, photoUrl: null }),
      store: {} as UserStore,
      copies: noCopies(),
      now: () => NOW,
      clock: () => NOW,
      online: () => true,
      prefs: {} as DevicePrefs,
      ai: {} as AiClient,
      voice,
      settings: () => DEFAULT_SETTINGS,
      topics: () => [],
      inbox: () => [],
      practice: {
        due: () => [card('a')],
        fresh: () => [],
        items: noItems(),
        schedulers: createMemo(async () => schedulers),
      },
      synced: () => true,
      whenSynced: () => true,
      keeps: () => true,
      save: async () => true,
      signOut: async () => {},
      showTheme: () => {},
    };
    return (
      <AppContext value={app}>
        <Router>
          {(route) => (
            <>
              <Loading>{route.children}</Loading>
              <Show when={listening()}>
                <Shortcuts onCapture={onCapture} />
              </Show>
            </>
          )}
        </Router>
      </AppContext>
    );
  });
  await screen.findByRole('button', { name: 'Start practice' });
  setListening(true);
  return { history, onCapture };
}

/** Presses a key as the browser reports it; returns true when something claimed it. */
function press(key: string, options: KeyboardEventInit = {}, target: EventTarget = document.body) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

const field = () => screen.getByRole('textbox', { name: 'Add a word, phrase or question' });

beforeEach(() => {
  vi.mocked(cardsAhead).mockResolvedValue({ cards: [], next: undefined });
  vi.mocked(newCardsStream).mockReturnValue((next) => {
    next([]);
    return () => {};
  });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Shortcuts', () => {
  it('opens capture with ⌘K, Ctrl+K or C, also on a Cyrillic layout', async () => {
    const { onCapture } = await setup();

    expect(press('k', { metaKey: true })).toBe(true);
    expect(press('k', { ctrlKey: true })).toBe(true);
    expect(press('C', { shiftKey: true })).toBe(true);
    expect(press('с', { code: 'KeyC' })).toBe(true);
    expect(onCapture).toHaveBeenCalledTimes(4);

    // Other modified keys stay with the browser.
    expect(press('k', { metaKey: true, shiftKey: true })).toBe(false);
    expect(press('c', { altKey: true })).toBe(false);
    expect(onCapture).toHaveBeenCalledTimes(4);
  });

  it('goes to Today, Inbox, Library and Settings with G then T, I, L or S', async () => {
    const { history } = await setup();

    for (const [key, path] of [
      ['i', '/inbox'],
      ['l', '/library'],
      ['s', '/settings'],
      ['t', '/'],
    ] as const) {
      press('g');
      expect(press(key)).toBe(true);
      await waitFor(() => expect(history.get()).toBe(path));
    }

    // Shift held for the second key: a lone Shift press does not end the sequence.
    press('g');
    press('Shift', { shiftKey: true });
    expect(press('I', { shiftKey: true })).toBe(true);
    await waitFor(() => expect(history.get()).toBe('/inbox'));
  });

  it('G then S opens Settings and does not also start a session on Today', async () => {
    const { history } = await setup();

    press('g');
    press('s');

    await waitFor(() => expect(history.get()).toBe('/settings'));
    expect(screen.queryByText('Practice screen')).toBeNull();
  });

  it('counts the second key only for a moment after G, or right after it', async () => {
    const { history } = await setup();

    press('g');
    press('x');
    press('i');
    expect(history.get()).toBe('/');

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    press('g');
    vi.advanceTimersByTime(1500);
    vi.useRealTimers();

    // Too late for "G then S": S is Today's own shortcut again.
    press('s');
    await waitFor(() => expect(history.get()).toBe('/practice'));
  });

  it('lists every shortcut with ?, and Escape closes the list', async () => {
    await setup();
    const user = userEvent.setup();

    expect(press('?', { shiftKey: true })).toBe(true);

    const sheet = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    const headings = within(sheet).getAllByRole('heading', { level: 3 });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      'Anywhere',
      'Today',
      'Practice',
      'Inbox item',
      'Library',
    ]);
    const settings = within(sheet).getByText('Go to Settings').closest('div');
    expect(settings?.querySelector('dd')?.textContent).toBe('G then S');
    const capture = within(sheet).getByText('Capture').closest('div');
    expect([...(capture?.querySelectorAll('kbd') ?? [])].map((key) => key.textContent)).toEqual([
      'Ctrl+K',
      'C',
    ]);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('lists the keys of voice input where the browser has it', async () => {
    await setup({ voice: createFakeVoice().voice });
    press('?', { shiftKey: true });
    const sheet = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(sheet).getByRole('heading', { name: 'Voice input' })).toBeTruthy();
    const back = within(sheet).getByText('Take back what was said').closest('div');
    expect(back?.querySelector('dd')?.textContent).toBe('Escape');
  });

  it('shows ⌘ on a Mac, and says its name to screen readers', async () => {
    const agent = vi
      .spyOn(navigator, 'userAgent', 'get')
      .mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
    onTestFinished(() => agent.mockRestore());
    await setup();

    press('?', { shiftKey: true });
    const sheet = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    const keyOf = (action: string) =>
      within(sheet).getByText(action).closest('div')?.querySelector('kbd');
    expect(Array.from(keyOf('Capture')?.children ?? [], (part) => part.textContent)).toEqual([
      '⌘K',
      'Command K',
    ]);
    expect(keyOf('Capture')?.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    expect(keyOf('Approve')?.lastElementChild?.textContent).toBe('Command Enter');
  });

  it('does nothing while the learner types or works in a sheet', async () => {
    const { history, onCapture } = await setup();

    expect(press('c', {}, field())).toBe(false);
    expect(press('k', { ctrlKey: true }, field())).toBe(false);
    press('g', {}, field());
    press('i', {}, field());
    expect(press('c', { isComposing: true })).toBe(false);

    press('?', { shiftKey: true });
    const sheet = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(press('c', {}, sheet)).toBe(false);

    expect(onCapture).not.toHaveBeenCalled();
    expect(history.get()).toBe('/');
  });

  it('works while a checkbox, radio button or slider has focus, but not a text field', async () => {
    const { onCapture } = await setup();
    const inputs = ['checkbox', 'radio', 'range', 'text'].map((type) => {
      const input = document.createElement('input');
      input.type = type;
      document.body.append(input);
      onTestFinished(() => input.remove());
      return input;
    });

    expect(inputs.map((input) => press('c', {}, input))).toEqual([true, true, true, false]);
    expect(onCapture).toHaveBeenCalledTimes(3);
  });
});
