import { screen, waitFor } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { renderTest } from '~/test/render';
import { failOnStrictReads } from '~/test/strict-reads';
import { Disclosure } from './Disclosure';

describe('Disclosure', () => {
  failOnStrictReads();

  it('opens on its own, or follows the open state its owner keeps', async () => {
    const [open, setOpen] = createSignal(false);
    const onOpenChange = vi.fn();
    renderTest(() => (
      <>
        <Disclosure title="Practice sentences">Sentences</Disclosure>
        <Disclosure title="Add context" open={open()} onOpenChange={onOpenChange}>
          Context fields
        </Disclosure>
      </>
    ));
    const trigger = (name: string) => screen.getByRole('button', { name });

    // Without an open state it keeps its own.
    expect(screen.queryByText('Sentences')).toBeNull();
    await userEvent.click(trigger('Practice sentences'));
    expect(screen.getByText('Sentences')).toBeTruthy();

    // With one, a press only asks; the owner opens and closes it.
    await userEvent.click(trigger('Add context'));
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.queryByText('Context fields')).toBeNull();
    setOpen(true);
    flush();
    expect(screen.getByText('Context fields')).toBeTruthy();
    setOpen(false);
    flush();
    await waitFor(() => expect(screen.queryByText('Context fields')).toBeNull());
  });
});
