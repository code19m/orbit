import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { SignInError } from '~/data/auth';
import { renderTest } from '~/test/render';
import { NoAccess, SignIn } from './SignIn';

const button = () => screen.getByRole('button', { name: 'Continue with Google' });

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
