import { createRouter, memoryHistory } from '@solidjs/router';
import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reloadApp } from '~/platform';
import { renderTest } from '~/test/render';
import { Notices } from './Notices';

vi.mock('~/platform', async (original) => ({
  ...(await original<typeof import('~/platform')>()),
  reloadApp: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(reloadApp).mockClear();
});

function setup(path = '/') {
  const [online, setOnline] = createSignal(true);
  const [stuck, setStuck] = createSignal(false);
  const [unsaved, setUnsaved] = createSignal(0);
  const [failing, setFailing] = createSignal(false);
  const [ready, setReady] = createSignal(false);
  const apply = vi.fn();
  const show = () => (
    <Notices
      update={{ ready, apply }}
      connection={{ online, stuck, follow: () => () => {} }}
      saves={{ unsaved, failing }}
    />
  );
  const Router = createRouter({
    history: memoryHistory(path),
    routes: ['/', '/practice'].map((each) => ({ path: each, component: show })),
  });
  renderTest(() => <Router />);
  return { setOnline, setStuck, setUnsaved, setFailing, setReady, apply };
}

/** The text of each notice, with the value beside it, and its button. */
const notices = () => {
  flush();
  return screen.queryAllByRole('status').map((status) => status.parentElement?.textContent);
};
const reload = () => userEvent.click(screen.getByRole('button', { name: 'Reload' }));

describe('Notices', () => {
  it('shows none while all is well, also while a change is on its way', () => {
    const { setUnsaved } = setup();
    setUnsaved(1);
    expect(notices()).toEqual([]);
  });

  it('says that there is no connection, and how much waits for it', () => {
    const { setOnline, setUnsaved, setFailing } = setup();
    setOnline(false);
    expect(notices()).toEqual(['No connection']);
    setUnsaved(1);
    expect(notices()).toEqual(['No connection1 change to save']);
    // Of course nothing can be saved: one notice is enough.
    setUnsaved(2);
    setFailing(true);
    expect(notices()).toEqual(['No connection2 changes to save']);
  });

  it('offers to load the app again when the connection does not come back by itself', async () => {
    const { setOnline, setStuck } = setup();
    setOnline(false);
    setStuck(true);
    expect(notices()).toEqual(['No connectionReload']);
    await reload();
    expect(reloadApp).toHaveBeenCalledOnce();
  });

  it('says that changes cannot be saved, with the same way on', async () => {
    const { setUnsaved, setFailing } = setup();
    setUnsaved(3);
    setFailing(true);
    expect(notices()).toEqual(['Cannot save right now3 changesReload']);
    await reload();
    expect(reloadApp).toHaveBeenCalledOnce();
  });

  it.each([
    ['/', ['A new version of Orbit is ready.Reload']],
    ['/practice', []],
  ])('offers a new version at %s, but not during practice', async (path, expected) => {
    const { setReady, apply } = setup(path);
    setReady(true);
    expect(notices()).toEqual(expected);
    if (expected.length === 0) return;
    await reload();
    expect(apply).toHaveBeenCalledOnce();
    expect(reloadApp).not.toHaveBeenCalled();
  });
});
