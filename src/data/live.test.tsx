import { render } from '@solidjs/web';
import { waitFor } from '@testing-library/dom';
import { Loading } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { live, type Source } from './live';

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
