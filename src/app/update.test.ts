import { flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeEventSource } from '~/test/fake-events';
import {
  CHECK_EVERY_MS,
  createUpdate,
  type NextWorker,
  type RegisterOptions,
  type UpdateHost,
} from './update';

class FakeDocument extends FakeEventSource<{ visibilitychange: undefined }> {
  visibilityState: DocumentVisibilityState = 'visible';

  /** The learner leaves the app (another tab, another app, the phone sleeps) or comes back. */
  show(visible: boolean) {
    this.visibilityState = visible ? 'visible' : 'hidden';
    this.emit('visibilitychange', undefined);
  }
}

class FakeWorker extends FakeEventSource<{ statechange: undefined }> implements NextWorker {
  state = 'installed';

  moveTo(state: string) {
    this.state = state;
    this.emit('statechange', undefined);
  }
}

class FakeHost implements UpdateHost {
  readonly document = new FakeDocument();
  readonly navigator = {
    onLine: true,
    serviceWorker: { controller: {} as object | null },
  };

  setInterval(run: () => void, ms: number) {
    return setInterval(run, ms);
  }
}

/** `controlled`: whether a worker controls the page when it loads. */
function setup({ controlled = true } = {}) {
  let options: RegisterOptions | undefined;
  const takeOver = vi.fn(async () => {});
  const reload = vi.fn();
  const host = new FakeHost();
  if (!controlled) host.navigator.serviceWorker.controller = null;
  const update = createUpdate(
    (given) => {
      options = given;
      return takeOver;
    },
    reload,
    host,
  );
  if (!options) throw new Error('registerSW was not called');
  return { update, options, takeOver, reload, host };
}

/** A registration whose check answers only when the test says so. */
function fakeRegistration() {
  const answers: { resolve: () => void; reject: (error: Error) => void }[] = [];
  const registration = {
    waiting: null as NextWorker | null,
    update: vi.fn(() => new Promise<void>((resolve, reject) => answers.push({ resolve, reject }))),
  };
  return { registration, answers };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createUpdate', () => {
  it('shows the banner when a new version waits, and Reload asks it to take over', () => {
    const { update, options, takeOver, reload } = setup();
    expect(options.immediate).toBe(true);
    options.onNeedRefresh();
    flush();
    expect(update.ready()).toBe(true);

    update.apply();
    expect(takeOver).toHaveBeenCalledOnce();
    // The tab reloads once the new version controls it, not before.
    expect(reload).not.toHaveBeenCalled();
    options.onNeedReload();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('keeps a tab open when another tab switched versions, until its own Reload', () => {
    const { update, options, takeOver, reload } = setup();
    // Another tab pressed Reload: this tab, perhaps in a practice session, must not reload.
    options.onNeedReload();
    flush();
    expect(reload).not.toHaveBeenCalled();
    expect(update.ready()).toBe(true);

    // The new version already controls the tab: Reload only reloads the page.
    update.apply();
    expect(takeOver).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledOnce();
  });

  /** A page no worker controlled when it loaded, with a new version waiting. */
  function uncontrolled() {
    // The first visit, or a hard reload: the switch never reaches this page as onNeedReload.
    const parts = setup({ controlled: false });
    const { registration } = fakeRegistration();
    const next = new FakeWorker();
    registration.waiting = next;
    parts.options.onRegisteredSW('/sw.js', registration);
    parts.options.onNeedRefresh();
    return { ...parts, next };
  }

  it('reloads a page no worker controls once the new version is active', () => {
    const { update, takeOver, reload, next } = uncontrolled();
    update.apply();
    expect(takeOver).toHaveBeenCalledOnce();
    next.moveTo('activating');
    expect(reload).not.toHaveBeenCalled();
    next.moveTo('activated');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('reloads a page no worker controls when a newer version replaces the waiting one', () => {
    const { update, reload, next } = uncontrolled();
    update.apply();
    // Another deploy installed before this one took over: it never becomes active.
    next.moveTo('redundant');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('decides once, when the page loads, whether a worker controls it', () => {
    const { update, reload, host, next } = uncontrolled();
    // Whatever the page reads later, workbox-window decided when it registered, and
    // onNeedReload will not come: the page must still watch the new worker.
    host.navigator.serviceWorker.controller = {};
    update.apply();
    next.moveTo('activated');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('reloads at once a page no worker controls when nothing waits', () => {
    const { update, options, takeOver, reload } = setup({ controlled: false });
    options.onRegisteredSW('/sw.js', fakeRegistration().registration);
    update.apply();
    expect(reload).toHaveBeenCalledOnce();
    expect(takeOver).not.toHaveBeenCalled();
  });
});

describe('checks while the app stays open', () => {
  it('looks for a new version when the app is shown again, and hourly while it is in front', async () => {
    const { options, reload, host } = setup();
    const { registration, answers } = fakeRegistration();
    options.onRegisteredSW('/sw.js', registration);
    // Loading the page already looked.
    expect(registration.update).not.toHaveBeenCalled();

    host.document.show(false);
    expect(registration.update).not.toHaveBeenCalled();
    // A phone that slept for days: the app is shown again.
    host.document.show(true);
    expect(registration.update).toHaveBeenCalledTimes(1);
    answers[0]?.resolve();

    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS - 1);
    expect(registration.update).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(registration.update).toHaveBeenCalledTimes(2);

    // What a check finds waits for Reload (onNeedRefresh); a check never reloads by itself.
    expect(reload).not.toHaveBeenCalled();
  });

  it('skips a check while hidden, offline or already checking, and tries again after a failure', async () => {
    const { options, host } = setup();
    const { registration, answers } = fakeRegistration();
    options.onRegisteredSW('/sw.js', registration);

    host.document.show(false);
    vi.advanceTimersByTime(CHECK_EVERY_MS);
    host.navigator.onLine = false;
    host.document.show(true);
    expect(registration.update).not.toHaveBeenCalled();

    host.navigator.onLine = true;
    host.document.show(true);
    host.document.show(true);
    expect(registration.update).toHaveBeenCalledTimes(1);

    // The request failed: the next chance checks again.
    answers[0]?.reject(new TypeError('Failed to update a ServiceWorker'));
    await vi.advanceTimersByTimeAsync(0);
    host.document.show(true);
    expect(registration.update).toHaveBeenCalledTimes(2);
  });
});
