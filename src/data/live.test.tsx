import { render } from '@solidjs/web';
import { waitFor } from '@testing-library/dom';
import { Loading } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lasting, live, type Source, startingWith } from './live';

/** A source the test pushes values into, as a Firestore listener would. */
function pushSource() {
  let push: (value: string) => void = () => {};
  const unsubscribe = vi.fn();
  const source: Source<string> = (next) => {
    push = next;
    return unsubscribe;
  };
  return { source, unsubscribe, push: (value: string) => push(value) };
}

it('waits in Loading for the first value, follows updates and unsubscribes on cleanup', async () => {
  const { source, unsubscribe, push } = pushSource();
  const container = document.createElement('div');
  const dispose = render(() => {
    const value = live(() => source);
    return (
      <Loading fallback={<p>Loading</p>}>
        <p>{value()}</p>
      </Loading>
    );
  }, container);

  expect(container.textContent).toBe('Loading');
  push('regard');
  await waitFor(() => expect(container.textContent).toBe('regard'));
  push('regardless');
  await waitFor(() => expect(container.textContent).toBe('regardless'));

  expect(unsubscribe).not.toHaveBeenCalled();
  dispose();
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it('shows a value known already without waiting', async () => {
  const { source, push } = pushSource();
  const container = document.createElement('div');
  const dispose = render(() => {
    const value = live(() => startingWith('regard', source));
    return (
      <Loading fallback={<p>Loading</p>}>
        <p>{value()}</p>
      </Loading>
    );
  }, container);

  expect(container.textContent).toBe('regard');
  push('regardless');
  await waitFor(() => expect(container.textContent).toBe('regardless'));
  dispose();
});

describe('lasting', () => {
  /** A listener that the test ends with a failure, as the server does when it refuses one. */
  function endingSource() {
    let push: (value: string) => void = () => {};
    let refuse: (error: unknown) => void = () => {};
    const starts = vi.fn();
    const source: Source<string> = (next, error) => {
      starts();
      push = next;
      refuse = error;
      return () => {};
    };
    return { source, starts, push: (value: string) => push(value), refuse: () => refuse('no') };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('passes on a failure before the first value', () => {
    const { source, starts, refuse } = endingSource();
    const error = vi.fn();
    lasting(source)(() => {}, error);
    refuse();
    vi.runAllTimers();
    expect(error).toHaveBeenCalledWith('no');
    expect(starts).toHaveBeenCalledTimes(1);
  });

  it('starts again after a later failure, waiting longer each time until a value arrives', () => {
    const { source, starts, push, refuse } = endingSource();
    const values: string[] = [];
    const error = vi.fn();
    lasting(source)((value) => values.push(value), error);
    push('regard');

    for (const [index, wait] of [2_000, 10_000, 60_000, 60_000].entries()) {
      refuse();
      vi.advanceTimersByTime(wait - 1);
      expect(starts).toHaveBeenCalledTimes(index + 1);
      vi.advanceTimersByTime(1);
      expect(starts).toHaveBeenCalledTimes(index + 2);
    }
    push('regardless');
    refuse();
    vi.advanceTimersByTime(2_000);
    expect(starts).toHaveBeenCalledTimes(6);
    expect(values).toEqual(['regard', 'regardless']);
    expect(error).not.toHaveBeenCalled();
  });

  it('does not start again once it is stopped', () => {
    const { source, starts, push, refuse } = endingSource();
    const stop = lasting(source)(
      () => {},
      () => {},
    );
    push('regard');
    refuse();
    stop();
    vi.runAllTimers();
    expect(starts).toHaveBeenCalledTimes(1);
  });
});
