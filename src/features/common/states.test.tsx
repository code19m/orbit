import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createMemo, createSignal, Errored, flush, Loading } from 'solid-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppContext, type AppServices } from '~/features/context';
import { isCodeFailure, reloadApp } from '~/platform';
import { renderTest } from '~/test/render';
import { Failed, KEPT_MS, Waiting } from './states';

vi.mock('~/platform', () => ({ isCodeFailure: vi.fn(() => false), reloadApp: vi.fn() }));

const NEEDS_CONNECTION = 'This needs a connection.';
const buttons = () => screen.queryAllByRole('button').map((button) => button.textContent);

describe('Waiting', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    return () => vi.useRealTimers();
  });

  function setup(startOnline: boolean) {
    const [online, setOnline] = createSignal(startOnline);
    renderTest(() => (
      <AppContext value={{ online } as Partial<AppServices> as AppServices}>
        <Waiting>
          <p>Skeleton</p>
        </Waiting>
      </AppContext>
    ));
    return { setOnline };
  }

  it('says what it waits for without a connection, once the device had time to look', async () => {
    const { setOnline } = setup(false);
    // What this device keeps shows a moment later: until then, nothing says it is missing.
    expect(screen.getByText('Skeleton')).toBeTruthy();
    expect(screen.queryByText(NEEDS_CONNECTION)).toBeNull();

    await vi.advanceTimersByTimeAsync(KEPT_MS);
    expect(screen.getByRole('status').textContent).toContain(NEEDS_CONNECTION);
    expect(screen.queryByText('Skeleton')).toBeNull();

    setOnline(true);
    flush();
    expect(screen.getByText('Skeleton')).toBeTruthy();
    expect(screen.queryByText(NEEDS_CONNECTION)).toBeNull();
  });

  it('shows the skeleton for as long as it takes with a connection', async () => {
    const { setOnline } = setup(true);
    await vi.advanceTimersByTimeAsync(KEPT_MS * 20);
    expect(screen.getByText('Skeleton')).toBeTruthy();

    // The connection drops while it loads.
    setOnline(false);
    flush();
    expect(screen.getByText(NEEDS_CONNECTION)).toBeTruthy();
  });
});

describe('Failed', () => {
  const report = vi.spyOn(console, 'error');
  beforeEach(() => {
    report.mockImplementation(() => {});
    vi.mocked(isCodeFailure).mockReturnValue(false);
  });

  /** A screen that loads through `load`, as `<Loading>` and `<Errored>` show it. */
  function setup(load: () => Promise<string>, startOnline = true) {
    const [online, setOnline] = createSignal(startOnline);
    function Content() {
      const text = createMemo(() => load());
      return <p>{text()}</p>;
    }
    renderTest(() => (
      <Errored
        fallback={(error, reset) => (
          <Failed
            title="Could not open this screen."
            error={error()}
            online={online()}
            onRetry={reset}
          />
        )}
      >
        <Loading fallback={<p>Skeleton</p>}>
          <Content />
        </Loading>
      </Errored>
    ));
    return { setOnline };
  }

  it('says what failed, reports it once, and loads it again', async () => {
    const error = new Error('broken');
    const load = vi.fn().mockRejectedValueOnce(error).mockResolvedValue('The screen');
    setup(load);

    await screen.findByText('Could not open this screen.');
    expect(report.mock.calls).toEqual([['Orbit:', error]]);
    // Nothing says that the connection is to blame when it may not be.
    expect(screen.queryByText('Check your connection.')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('The screen')).toBeTruthy();
    expect(screen.queryByText('Could not open this screen.')).toBeNull();
  });

  it('names the connection when the server was not reached', async () => {
    setup(() => Promise.reject(Object.assign(new Error('offline'), { code: 'unavailable' })));
    expect(await screen.findByText('Check your connection.')).toBeTruthy();
    expect(buttons()).toEqual(['Try again']);
  });

  it('loads the app again when a part of it did not load', async () => {
    vi.mocked(isCodeFailure).mockReturnValue(true);
    const load = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    setup(load);

    await screen.findByText('Could not open this screen.');
    expect(buttons()).toEqual(['Reload']);
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reloadApp).toHaveBeenCalledOnce();
    expect(load).toHaveBeenCalledOnce();
  });

  it('waits without a connection, and tries again by itself when it is back', async () => {
    const load = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const { setOnline } = setup(load, false);

    await screen.findByText(NEEDS_CONNECTION);
    expect(buttons()).toEqual([]);
    expect(load).toHaveBeenCalledOnce();

    // Back, but it fails once more: from here the learner tries again.
    setOnline(true);
    await screen.findByText('Could not open this screen.');
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));

    setOnline(false);
    await screen.findByText(NEEDS_CONNECTION);
    load.mockResolvedValue('The screen');
    setOnline(true);
    expect(await screen.findByText('The screen')).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(3);
  });
});
