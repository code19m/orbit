import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignInError } from '~/data/auth';
import { renderTest } from '~/test/render';
import { NoAccess, SignIn } from './SignIn';

const button = () => screen.getByRole('button', { name: 'Continue with Google' });
/** How long the screen waits for sign-in before it says to check the connection. */
const WAIT_MS = 15_000;

describe('SignIn', () => {
  it('signs in once for a double click, and says what to do when the network fails', async () => {
    let fail = (_error: unknown) => {};
    const signIn = vi.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          fail = reject;
        }),
    );
    renderTest(() => <SignIn signIn={signIn} online={() => true} />);

    // Two clicks in one tick: the busy state has not been drawn yet.
    button().click();
    button().click();
    expect(signIn).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(button().getAttribute('aria-busy')).toBe('true'));

    fail(new SignInError('network'));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Could not sign in. Check your connection and try again.',
    );
    expect(button().getAttribute('aria-busy')).toBeNull();
  });

  it('shows nothing when the learner closes the popup', async () => {
    renderTest(() => <SignIn signIn={async () => {}} online={() => true} />);

    await userEvent.click(button());

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('reports a redirect sign-in that failed before the page loaded', () => {
    renderTest(() => (
      <SignIn signIn={async () => {}} online={() => true} failure={new SignInError('failed')} />
    ));

    expect(screen.getByRole('alert').textContent).toBe('Could not sign in. Try again in a moment.');
  });

  it('waits for the connection', async () => {
    const [online, setOnline] = createSignal(false);
    renderTest(() => <SignIn signIn={async () => {}} online={online} />);

    expect((button() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('No connection. Signing in needs the internet.')).toBeTruthy();

    setOnline(true);
    await vi.waitFor(() => expect((button() as HTMLButtonElement).disabled).toBe(false));
  });
});

describe('SignIn: a sign-in that waits', () => {
  // Before the popup opens, Firebase loads Google's script with no time limit; when it never
  // arrives, sign-in neither ends nor fails. Each try here ends only when the test says so.
  function stalled() {
    const tries: { resolve: () => void; reject: (error: unknown) => void }[] = [];
    const signIn = vi.fn(
      () => new Promise<void>((resolve, reject) => tries.push({ resolve, reject })),
    );
    const { unmount } = renderTest(() => <SignIn signIn={signIn} online={() => true} />);
    return { signIn, tries, unmount };
  }
  const press = () => {
    button().click();
    flush();
  };
  const blur = () => window.dispatchEvent(new Event('blur'));
  const focus = () => window.dispatchEvent(new Event('focus'));
  const show = (state: DocumentVisibilityState) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const busy = () => button().getAttribute('aria-busy') === 'true';
  const messages = () => screen.queryAllByRole('alert').map((alert) => alert.textContent);
  const wait = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    flush();
  };
  const NETWORK = 'Could not sign in. Check your connection and try again.';

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    // Back to jsdom's own value.
    Reflect.deleteProperty(document, 'visibilityState');
  });

  it('stops waiting after 15 seconds, says to check the connection, and allows another try', async () => {
    const { signIn } = stalled();

    press();
    await wait(WAIT_MS - 1);
    expect(busy()).toBe(true);
    expect(messages()).toEqual([]);

    await wait(1);
    expect(messages()).toEqual([NETWORK]);
    expect(busy()).toBe(false);

    press();
    expect(signIn).toHaveBeenCalledTimes(2);
    expect(busy()).toBe(true);
  });

  it('shows nothing when sign-in ends in time', async () => {
    const { tries } = stalled();

    press();
    await wait(10_000);
    tries[0]?.resolve();
    await wait(60_000);

    expect(messages()).toEqual([]);
    expect(busy()).toBe(false);
  });

  it.each([
    { popup: 'takes the focus', leave: blur, back: focus },
    {
      popup: 'opens as a tab that hides the page',
      leave: () => show('hidden'),
      back: () => show('visible'),
    },
  ])(
    'keeps waiting while the popup $popup, and waits the full time again after',
    async ({ leave, back }) => {
      stalled();

      press();
      await wait(10_000);
      // Choosing an account in the popup can take minutes.
      leave();
      await wait(5 * 60_000);
      expect(messages()).toEqual([]);
      expect(busy()).toBe(true);

      // Back on the page, Firebase may still need 10 s to notice a closed popup.
      back();
      await wait(WAIT_MS - 1);
      expect(messages()).toEqual([]);
      await wait(1);
      expect(messages()).toEqual([NETWORK]);
    },
  );

  it('does not wait longer when the page gets the focus while the wait runs', async () => {
    stalled();

    press();
    await wait(10_000);
    // As after a visibility change, which already started the wait again.
    focus();
    await wait(5_000);

    expect(messages()).toEqual([NETWORK]);
  });

  it('leaves nothing running when the screen goes', async () => {
    const { unmount } = stalled();

    press();
    unmount();
    blur();
    focus();
    show('hidden');
    show('visible');

    // Timers that are not the screen's end before its wait would: Solid's dev tools time a
    // press whose handler is still running. A wait the screen left would still be running.
    await vi.advanceTimersByTimeAsync(WAIT_MS - 1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the message when sign-in works after the wait ran out', async () => {
    const { tries } = stalled();

    press();
    await wait(WAIT_MS);
    expect(messages()).toEqual([NETWORK]);

    tries[0]?.resolve();
    await wait(0);
    expect(messages()).toEqual([]);
    expect(busy()).toBe(false);
  });

  it('adds nothing when sign-in fails after the wait ran out', async () => {
    const { tries } = stalled();

    press();
    await wait(WAIT_MS);
    tries[0]?.reject(new SignInError('failed'));
    await wait(0);

    expect(messages()).toEqual([NETWORK]);
  });

  it('lets a try that ran out of time end without ending the next one', async () => {
    const { tries } = stalled();

    press();
    await wait(WAIT_MS);
    press();
    // A new popup replaces the old one, so Firebase ends the first try.
    tries[0]?.resolve();
    await wait(0);
    expect(busy()).toBe(true);

    await wait(WAIT_MS);
    expect(messages()).toEqual([NETWORK]);
    expect(busy()).toBe(false);
  });
});

describe('NoAccess', () => {
  it('names the account and offers another one', async () => {
    const useAnother = vi.fn(async () => {});
    const account = { uid: 'u1', name: 'Kim', email: 'kim@example.test', photoUrl: null };
    renderTest(() => <NoAccess account={account} useAnother={useAnother} />);

    expect(
      screen.getByText('This account does not have access to this copy of Orbit.'),
    ).toBeTruthy();
    expect(screen.getByText('kim@example.test')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Use another account' }));
    expect(useAnother).toHaveBeenCalledTimes(1);
  });

  it('says so when signing out fails, and allows another try', async () => {
    const useAnother = vi.fn<() => Promise<void>>(async () => {
      throw new Error('offline');
    });
    const account = { uid: 'u1', name: 'Kim', email: null, photoUrl: null };
    renderTest(() => <NoAccess account={account} useAnother={useAnother} />);

    await userEvent.click(screen.getByRole('button', { name: 'Use another account' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not sign out. Try again in a moment.',
    );

    useAnother.mockResolvedValueOnce(undefined);
    await userEvent.click(screen.getByRole('button', { name: 'Use another account' }));
    await vi.waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(useAnother).toHaveBeenCalledTimes(2);
  });
});
