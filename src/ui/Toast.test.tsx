import { screen, waitFor } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush, OBSERVE, Show } from 'solid-js';
import { attribution } from 'solid-js/attribution';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { renderTest } from '~/test/render';
import { failOnStrictReads } from '~/test/strict-reads';
import { dismissToast, showToast, ToastRegion } from './Toast';

describe('Toast', () => {
  failOnStrictReads();

  it('shows the message and closes after its action runs', async () => {
    const onAction = vi.fn();
    renderTest(() => <ToastRegion />);

    showToast({ message: 'Moved to Library.', action: { label: 'Undo', onAction } });

    const message = await screen.findByText('Moved to Library.');
    // Announced politely: it must not interrupt what a screen reader is saying.
    expect(message.closest('[aria-live]')?.getAttribute('aria-live')).toBe('polite');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onAction).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText('Moved to Library.')).toBeNull());
  });

  it("closes from its action without copying the toast's entry in Kobalte's store", async () => {
    // Solid's attribution engine reports a store entry replaced by a copy of itself
    // (IMMUTABLE_UPDATE_IN_STORE); Kobalte's `toaster.dismiss` makes one.
    onTestFinished(attribution.enable());
    const capture = OBSERVE?.diagnostics.capture();
    if (!capture) throw new Error("Solid's dev build is needed to see store diagnostics.");
    onTestFinished(() => void capture.stop());
    const copies = () =>
      capture.events.filter((event) => event.code === 'IMMUTABLE_UPDATE_IN_STORE');
    renderTest(() => <ToastRegion />);

    showToast({ message: 'Moved to Library.', action: { label: 'Undo', onAction: () => {} } });
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.queryByText('Moved to Library.')).toBeNull());
    expect(copies()).toEqual([]);

    // The check sees such a copy: closing a toast from outside it makes one.
    const id = showToast({ message: 'Saved.' });
    await screen.findByText('Saved.');
    dismissToast(id);
    await waitFor(() => expect(copies()).not.toEqual([]));
  });

  it('sits in a region named Notifications, with no shortcut that takes focus from a field', async () => {
    renderTest(() => <ToastRegion />);
    const field = document.createElement('input');
    document.body.append(field);
    onTestFinished(() => field.remove());

    showToast({ message: 'Saved.', action: { label: 'Undo', onAction: () => {} } });
    await screen.findByText('Saved.');
    expect(screen.getByRole('region', { name: 'Notifications' })).toBeTruthy();

    // Kobalte's region hotkey (Alt+T) would move focus to the toasts while the learner types.
    field.focus();
    await userEvent.keyboard('{Alt>}t{/Alt}');
    expect(document.activeElement).toBe(field);
  });

  it('makes each toast a status of its own, outside any list', async () => {
    renderTest(() => <ToastRegion />);

    showToast({ message: 'Saved.' });
    showToast({ message: 'Item discarded.' });

    expect(await screen.findByRole('status', { name: 'Saved.' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Item discarded.' })).toBeTruthy();
    // A list may hold only list items: a status inside one breaks the list (axe: list).
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('takes its toasts with it when the region goes, so a later region starts empty', async () => {
    const [shown, setShown] = createSignal(true);
    renderTest(() => (
      // A new region each time `shown` turns true.
      <Show when={shown()}>
        <ToastRegion />
      </Show>
    ));
    showToast({ message: 'Item discarded.', action: { label: 'Undo', onAction: () => {} } });
    expect(await screen.findByText('Item discarded.')).toBeTruthy();

    setShown(false);
    flush();
    setShown(true);
    flush();

    expect(screen.queryByText('Item discarded.')).toBeNull();
  });
});
