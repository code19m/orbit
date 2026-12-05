import { browserHistory, createRouter } from '@solidjs/router';
import { screen, waitFor } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush, Loading } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import { captureItem, removeItem } from '~/data/items';
import type { UserStore } from '~/data/store';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { AppContext, type AppServices } from '~/features/context';
import type { DevicePrefs } from '~/platform';
import { NOW } from '~/test/cards';
import { renderTest } from '~/test/render';
import { clearToasts, ToastRegion } from '~/ui';
import { ShareTarget } from './ShareTarget';

vi.mock('~/data/items', () => ({ captureItem: vi.fn(), removeItem: vi.fn() }));

const SHARED =
  '/capture?title=Article&text=regardless%20of%20the%20rain&url=https%3A%2F%2Fex.com%2Fa';

/**
 * Opens the share target on the browser's own history, as Android opens it, so a test can
 * render it again over the same address and history entry, as a reload does.
 */
function open(start: { online?: boolean } = {}) {
  const [online, setOnline] = createSignal(start.online ?? true);
  // An account per test: shares saved in one test are not this account's.
  const store = { uid: expect.getState().currentTestName ?? 'u1' } as UserStore;
  const Router = createRouter({
    history: browserHistory(),
    routes: [
      { path: '/', component: () => <p>Today screen</p> },
      { path: '/capture', component: ShareTarget },
      { path: '/inbox', component: () => <p>Inbox screen</p> },
    ],
  });
  const { unmount } = renderTest(() => {
    const app: AppServices = {
      account: () => ({ uid: store.uid, name: 'Kim', email: null, photoUrl: null }),
      store,
      now: () => NOW,
      clock: () => NOW,
      online,
      prefs: {} as DevicePrefs,
      ai: {} as AiClient,
      settings: () => DEFAULT_SETTINGS,
      topics: () => [],
      inbox: () => [],
      practice: {} as AppServices['practice'],
      signOut: async () => {},
    };
    return (
      <AppContext value={app}>
        <Router>{(route) => <Loading>{route.children}</Loading>}</Router>
        <ToastRegion />
      </AppContext>
    );
  });
  return { store, setOnline, unmount };
}

/** Arrives from another app's share sheet: a new history entry with the shared query. */
function arrive(url: string) {
  window.history.pushState(null, '', url);
}

const status = () => screen.getByRole('status');

beforeEach(() => {
  vi.mocked(captureItem).mockResolvedValue('item-1');
  vi.mocked(removeItem).mockResolvedValue();
});
afterEach(() => {
  clearToasts();
  window.history.replaceState(null, '', '/');
});

describe('ShareTarget', () => {
  it('saves the shared text once, with the page as its source, and takes the query away', async () => {
    arrive(SHARED);
    const entries = window.history.length;
    const { store, setOnline } = open();

    expect(await screen.findByText('Saved to your Inbox.')).toBeTruthy();
    expect(screen.getByText('regardless of the rain')).toBeTruthy();
    expect(vi.mocked(captureItem)).toHaveBeenCalledWith(
      store,
      { text: 'regardless of the rain', source: 'share', context: { source: 'https://ex.com/a' } },
      NOW,
    );
    // Replaced, not added: Back leaves the share target instead of saving again.
    expect(window.location.pathname + window.location.search).toBe('/capture');
    expect(window.history.length).toBe(entries);
    expect(screen.getByRole('link', { name: 'Open Inbox' }).getAttribute('href')).toBe('/inbox');

    // The screen updates (the connection drops and returns) without saving again.
    setOnline(false);
    flush();
    setOnline(true);
    flush();
    expect(vi.mocked(captureItem)).toHaveBeenCalledTimes(1);
  });

  it('after a reload, shows what was saved and saves nothing', async () => {
    arrive(SHARED);
    const first = open();
    await screen.findByText('Saved to your Inbox.');

    first.unmount();
    open();

    expect(await screen.findByText('Saved to your Inbox.')).toBeTruthy();
    expect(screen.getByText('regardless of the rain')).toBeTruthy();
    expect(vi.mocked(captureItem)).toHaveBeenCalledTimes(1);
  });

  it('shown again while saving, waits for the first save instead of saving twice', async () => {
    let finish = (_id: string) => {};
    vi.mocked(captureItem).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    arrive(SHARED);
    const first = open();
    await waitFor(() => expect(vi.mocked(captureItem)).toHaveBeenCalledTimes(1));
    expect(status().textContent).toBe('Saving to your Inbox.');
    expect(status().getAttribute('aria-busy')).toBe('true');

    first.unmount();
    open();
    finish('item-1');

    expect(await screen.findByText('Saved to your Inbox.')).toBeTruthy();
    expect(vi.mocked(captureItem)).toHaveBeenCalledTimes(1);
  });

  it('Undo removes the item, and the page then says so', async () => {
    arrive(SHARED);
    const { store } = open();
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Undo' }));

    expect(vi.mocked(removeItem)).toHaveBeenCalledWith(store, 'item-1');
    expect(await screen.findByText('Removed from your Inbox.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to Today' }).getAttribute('href')).toBe('/');
  });

  it('when Undo fails, keeps the result and says what to do', async () => {
    vi.mocked(removeItem).mockRejectedValue(new Error('The item is no longer in the Inbox.'));
    arrive(SHARED);
    open();
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Undo' }));

    expect(
      await screen.findByText('Could not undo. You can discard the item in the Inbox.'),
    ).toBeTruthy();
    expect(screen.getByText('Saved to your Inbox.')).toBeTruthy();
  });

  it('says when there was nothing to save', async () => {
    arrive('/capture?title=&text=%20%20&url=');
    open();

    expect(await screen.findByText('There was nothing to save in what you shared.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to Today' }).getAttribute('href')).toBe('/');
    expect(vi.mocked(captureItem)).not.toHaveBeenCalled();
  });

  it('offline, waits and saves once the connection returns', async () => {
    arrive(SHARED);
    const { setOnline } = open({ online: false });

    expect(await screen.findByText('No connection. Saving needs the internet.')).toBeTruthy();
    expect(screen.getByText('Orbit saves it when you are back online.')).toBeTruthy();
    expect(vi.mocked(captureItem)).not.toHaveBeenCalled();

    setOnline(true);
    expect(await screen.findByText('Saved to your Inbox.')).toBeTruthy();
    expect(vi.mocked(captureItem)).toHaveBeenCalledTimes(1);
  });

  it('says when saving failed, and Try again saves', async () => {
    vi.mocked(captureItem).mockRejectedValueOnce(new Error('unavailable'));
    arrive(SHARED);
    open();
    const user = userEvent.setup();

    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Saved to your Inbox.')).toBeTruthy();
    expect(vi.mocked(captureItem)).toHaveBeenCalledTimes(2);
  });
});
