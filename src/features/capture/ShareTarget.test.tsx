import { browserHistory, createRouter } from '@solidjs/router';
import { screen, waitFor } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush, Loading } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import { captureOnce, newItemId, removeItem } from '~/data/items';
import type { UserStore } from '~/data/store';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { AppContext, type AppServices } from '~/features/context';
import type { DevicePrefs } from '~/platform';
import { NOW } from '~/test/cards';
import { renderTest } from '~/test/render';
import { failOnStrictReads } from '~/test/strict-reads';
import { clearToasts, ToastRegion } from '~/ui';
import { ShareTarget } from './ShareTarget';

vi.mock('~/data/items', () => ({
  captureOnce: vi.fn(),
  newItemId: vi.fn(),
  removeItem: vi.fn(),
}));

const SHARED =
  '/capture?title=Article&text=regardless%20of%20the%20rain&url=https%3A%2F%2Fex.com%2Fa';
const CAPTURE = {
  text: 'regardless of the rain',
  source: 'share',
  context: { source: 'https://ex.com/a' },
};

/** The account of the running test, so nothing one test keeps is another test's. */
const testUid = () => expect.getState().currentTestName ?? 'u1';

/**
 * Opens the share target on the browser's own history, as Android opens it, so a test can
 * render it again over the same address and history entry, as a reload does.
 */
function open(start: { online?: boolean } = {}) {
  const [online, setOnline] = createSignal(start.online ?? true);
  const store = { uid: testUid() } as UserStore;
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
      showTheme: () => {},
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

const MATCH_MEDIA = window.matchMedia.bind(window);

/**
 * How the page was opened: as the installed app (display-mode standalone), as an Android share
 * opens it, or in a browser tab; and from which page (`''` for none).
 */
function launch(as: 'app' | 'tab', referrer = '') {
  const media = vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    ...MATCH_MEDIA(query),
    matches: as === 'app' && query === '(display-mode: standalone)',
  }));
  const from = vi.spyOn(document, 'referrer', 'get').mockReturnValue(referrer);
  onTestFinished(() => {
    media.mockRestore();
    from.mockRestore();
  });
}

/** Arrives from another app's share sheet: a new history entry with the shared query. */
function arrive(url: string, state: unknown = null) {
  window.history.pushState(state, '', url);
}

/** Goes to another page the way the browser does, so the router follows. */
function leaveFor(url: string) {
  window.history.pushState(null, '', url);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** A save that ends when the test says. */
function slowSave() {
  let finish = () => {};
  vi.mocked(captureOnce).mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  return () => finish();
}

const status = () => screen.getByRole('status');
const entryShare = () => (window.history.state as { share?: unknown } | null)?.share;

beforeEach(() => {
  launch('app');
  let made = 0;
  vi.mocked(newItemId).mockImplementation(() => `item-${++made}`);
  vi.mocked(captureOnce).mockResolvedValue();
  vi.mocked(removeItem).mockResolvedValue();
});
afterEach(() => {
  clearToasts();
  window.history.replaceState(null, '', '/');
});

describe('ShareTarget', () => {
  failOnStrictReads();

  it('moves the share and its item id into the history entry, then saves it once', async () => {
    const entryAtSave: unknown[] = [];
    vi.mocked(captureOnce).mockImplementation(async () => {
      entryAtSave.push({ address: window.location.search, share: entryShare() });
    });
    arrive(SHARED);
    const entries = window.history.length;
    const { store, setOnline } = open();

    expect(await screen.findByText('Saved to your Inbox.')).toBeTruthy();
    expect(screen.getByText('regardless of the rain')).toBeTruthy();
    expect(vi.mocked(captureOnce)).toHaveBeenCalledWith(store, 'item-1', CAPTURE, NOW);
    // The entry held the id, and the address no longer held the share, before the write.
    expect(entryAtSave).toEqual([
      {
        address: '',
        share: {
          status: 'saving',
          uid: store.uid,
          id: 'item-1',
          text: 'regardless of the rain',
          source: 'https://ex.com/a',
        },
      },
    ]);
    // Replaced, not added: Back leaves the share target.
    expect(window.location.pathname + window.location.search).toBe('/capture');
    expect(window.history.length).toBe(entries);
    expect(screen.getByRole('link', { name: 'Open Inbox' }).getAttribute('href')).toBe('/inbox');

    // The screen updates (the connection drops and returns) without saving again.
    setOnline(false);
    flush();
    setOnline(true);
    flush();
    expect(vi.mocked(captureOnce)).toHaveBeenCalledTimes(1);
  });

  it('after a reload, shows what was saved and saves nothing', async () => {
    arrive(SHARED);
    const first = open();
    await screen.findByText('Saved to your Inbox.');

    first.unmount();
    open();

    expect(await screen.findByText('Saved to your Inbox.')).toBeTruthy();
    expect(screen.getByText('regardless of the rain')).toBeTruthy();
    expect(vi.mocked(captureOnce)).toHaveBeenCalledTimes(1);
  });

  it('left during the save, and Back after a reload, saves under the same id', async () => {
    const finish = slowSave();
    arrive(SHARED);
    const first = open();
    await waitFor(() => expect(vi.mocked(captureOnce)).toHaveBeenCalledTimes(1));
    expect(status().textContent).toBe('Saving to your Inbox.');
    expect(status().getAttribute('aria-busy')).toBe('true');

    // The learner leaves while it saves, the save ends, and the app starts again.
    leaveFor('/inbox');
    expect(await screen.findByText('Inbox screen')).toBeTruthy();
    finish();
    first.unmount();
    open();
    expect(await screen.findByText('Inbox screen')).toBeTruthy();

    // Back finds the entry still saving: it saves under the id it holds, which writes
    // nothing when the item exists, and makes no new id.
    vi.mocked(captureOnce).mockResolvedValue();
    window.history.back();

    expect(await screen.findByText('Saved to your Inbox.')).toBeTruthy();
    expect(vi.mocked(captureOnce).mock.calls.map(([, id]) => id)).toEqual(['item-1', 'item-1']);
    expect(vi.mocked(newItemId)).toHaveBeenCalledTimes(1);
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

  it('ignores a result kept for another account', async () => {
    arrive('/capture', {
      share: { status: 'saved', uid: 'someone-else', id: 'item-9', text: 'their words' },
    });
    open();

    expect(await screen.findByText('There was nothing to save in what you shared.')).toBeTruthy();
    expect(screen.queryByText('their words')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(vi.mocked(captureOnce)).not.toHaveBeenCalled();
  });

  it('says when there was nothing to save', async () => {
    arrive('/capture?title=&text=%20%20&url=');
    open();

    expect(await screen.findByText('There was nothing to save in what you shared.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to Today' }).getAttribute('href')).toBe('/');
    expect(vi.mocked(captureOnce)).not.toHaveBeenCalled();
  });

  it('offline, waits, keeps its id across a reload, and saves once the connection returns', async () => {
    arrive(SHARED);
    const first = open({ online: false });

    expect(await screen.findByText('No connection. Saving needs the internet.')).toBeTruthy();
    expect(screen.getByText('Orbit saves it when you are back online.')).toBeTruthy();
    await waitFor(() => expect(entryShare()).toMatchObject({ status: 'saving', id: 'item-1' }));
    expect(vi.mocked(captureOnce)).not.toHaveBeenCalled();

    first.unmount();
    const { setOnline } = open({ online: false });
    expect(await screen.findByText('No connection. Saving needs the internet.')).toBeTruthy();
    setOnline(true);

    expect(await screen.findByText('Saved to your Inbox.')).toBeTruthy();
    expect(vi.mocked(captureOnce)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(captureOnce)).toHaveBeenCalledWith(expect.anything(), 'item-1', CAPTURE, NOW);
    expect(vi.mocked(newItemId)).toHaveBeenCalledTimes(1);
  });

  it('says when saving failed, and Try again saves under the same id', async () => {
    vi.mocked(captureOnce).mockRejectedValueOnce(new Error('unavailable'));
    arrive(SHARED);
    open();
    const user = userEvent.setup();

    expect(await screen.findByText('Could not save. Try again.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Saved to your Inbox.')).toBeTruthy();
    expect(vi.mocked(captureOnce).mock.calls.map(([, id]) => id)).toEqual(['item-1', 'item-1']);
  });

  describe('when the installed app was not opened directly, as by a link', () => {
    const WAITING = {
      status: 'review',
      id: 'item-1',
      text: 'regardless of the rain',
      source: 'https://ex.com/a',
    };

    it('in a browser tab, shows what was shared and saves it only on Save', async () => {
      launch('tab');
      arrive(SHARED);
      const { store } = open();
      const user = userEvent.setup();

      // At once: it never says "Saving" first.
      expect(status().textContent).toContain('Save this to your Inbox?');
      expect(status().getAttribute('aria-busy')).toBeNull();
      expect(screen.getByText('regardless of the rain')).toBeTruthy();
      expect(screen.getByText('Source: https://ex.com/a')).toBeTruthy();
      expect(
        screen.getByText('Orbit saves at once only what you share to it from another app.'),
      ).toBeTruthy();
      // The share leaves the address for the history entry, which waits with its item id.
      await waitFor(() => expect(entryShare()).toEqual({ ...WAITING, uid: store.uid }));
      expect(window.location.pathname + window.location.search).toBe('/capture');
      expect(screen.getByRole('link', { name: 'Go to Today' }).getAttribute('href')).toBe('/');
      expect(vi.mocked(captureOnce)).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('Saved to your Inbox.')).toBeTruthy();
      expect(vi.mocked(captureOnce)).toHaveBeenCalledTimes(1);
      expect(vi.mocked(captureOnce)).toHaveBeenCalledWith(store, 'item-1', CAPTURE, NOW);
    });

    it('in the installed app, waits for Save when a page linked here', async () => {
      launch('app', 'https://elsewhere.example/page');
      arrive(SHARED);
      open();

      expect(await screen.findByText('Save this to your Inbox?')).toBeTruthy();
      await waitFor(() => expect(entryShare()).toMatchObject(WAITING));
      expect(vi.mocked(captureOnce)).not.toHaveBeenCalled();
    });

    it('still waits after a reload, and Save pressed twice saves once, under the first id', async () => {
      launch('tab');
      arrive(SHARED);
      const first = open();
      await waitFor(() => expect(entryShare()).toMatchObject(WAITING));

      first.unmount();
      open();
      const save = await screen.findByRole('button', { name: 'Save' });
      expect(vi.mocked(captureOnce)).not.toHaveBeenCalled();
      save.click();
      save.click();

      expect(await screen.findByText('Saved to your Inbox.')).toBeTruthy();
      expect(vi.mocked(captureOnce).mock.calls.map(([, id]) => id)).toEqual(['item-1']);
      expect(vi.mocked(newItemId)).toHaveBeenCalledTimes(1);
    });

    it('offline, Save waits for the connection and says why', async () => {
      launch('tab');
      arrive(SHARED);
      const { setOnline } = open({ online: false });
      const user = userEvent.setup();

      const save = await screen.findByRole('button', { name: 'Save' });
      expect(save.hasAttribute('disabled')).toBe(true);
      expect(screen.getByText('No connection. Saving needs the internet.')).toBeTruthy();

      setOnline(true);
      await waitFor(() => expect(save.hasAttribute('disabled')).toBe(false));
      expect(screen.queryByText('No connection. Saving needs the internet.')).toBeNull();
      await user.click(save);

      expect(await screen.findByText('Saved to your Inbox.')).toBeTruthy();
      expect(vi.mocked(captureOnce)).toHaveBeenCalledTimes(1);
    });
  });
});
