import { toaster } from '@kobalte/core/toast';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush, OBSERVE, Show } from 'solid-js';
import { attribution } from 'solid-js/attribution';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { renderTest } from '~/test/render';
import { dismissToast, showToast, ToastRegion } from './Toast';

describe('Toast', () => {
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

  it("closes, from its action or from outside, without copying its entry in Kobalte's store", async () => {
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
    const id = showToast({ message: 'Item archived.' });
    await screen.findByText('Item archived.');
    dismissToast(id);
    await waitFor(() => expect(screen.queryByText('Item archived.')).toBeNull());
    expect(copies()).toEqual([]);

    // The check sees such a copy: Kobalte's own `dismiss` makes one.
    const copied = showToast({ message: 'Saved.' });
    await screen.findByText('Saved.');
    toaster.dismiss(copied);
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

  it('leaves the focus where it was when it is clicked', async () => {
    const onAction = vi.fn();
    renderTest(() => <ToastRegion />);
    const field = document.createElement('input');
    document.body.append(field);
    onTestFinished(() => field.remove());

    showToast({ message: 'Saved.', action: { label: 'Undo', onAction } });
    const message = await screen.findByText('Saved.');
    field.focus();
    await userEvent.click(message);
    expect(document.activeElement).toBe(field);
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onAction).toHaveBeenCalledOnce();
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

  describe('time on screen', () => {
    const undo = { label: 'Undo', onAction: () => {} };
    /** Lets time pass. A closed toast leaves the page one timer after its time is up. */
    const pass = (ms: number) => {
      vi.advanceTimersByTime(ms);
      flush();
      vi.advanceTimersByTime(1);
      flush();
    };
    const start = () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
      onTestFinished(() => void vi.useRealTimers());
      renderTest(() => <ToastRegion />);
    };
    const show = (options: Parameters<typeof showToast>[0]) => {
      showToast(options);
      pass(0);
      return screen.getByRole('status', { name: options.message });
    };
    const shown = () =>
      screen.queryAllByRole('status').map((toast) => toast.firstElementChild?.textContent);
    /** The learner goes to another tab or window, or comes back. */
    const setHidden = (hidden: boolean) => {
      const spy = vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
      onTestFinished(() => spy.mockRestore());
      fireEvent(document, new Event('visibilitychange'));
    };

    it('is 4 seconds, or 6 with an action to reach', () => {
      start();
      show({ message: 'Saved.' });
      show({ message: 'Item discarded.', action: undo });

      pass(3900);
      expect(shown()).toEqual(['Saved.', 'Item discarded.']);
      pass(200);
      expect(shown()).toEqual(['Item discarded.']);
      pass(1800);
      expect(shown()).toEqual(['Item discarded.']);
      pass(200);
      expect(shown()).toEqual([]);
    });

    it('ends for a toast that has the focus, but not from the keyboard', () => {
      start();
      const toast = show({ message: 'Saved.' });
      // As a browser reports it after a tap; jsdom does not tell it from the keyboard's.
      vi.spyOn(toast, 'matches').mockImplementation((selector) => selector === ':focus');
      toast.focus();
      pass(0);
      expect(document.activeElement).toBe(toast);

      pass(4100);
      expect(shown()).toEqual([]);
    });

    it('ends while another window is in front', () => {
      start();
      show({ message: 'Saved.' });
      fireEvent(window, new Event('blur'));
      pass(0);

      pass(4100);
      expect(shown()).toEqual([]);
    });

    it.each([
      ['moved over', fireEvent.pointerMove],
      ['pressed', fireEvent.pointerDown],
    ])('is at least 2 seconds more, for every toast, once the pointer %s one', (_, touch) => {
      start();
      const older = show({ message: 'Item discarded.', action: undo });
      show({ message: 'Saved.' });

      pass(3900);
      touch(older);
      pass(1900);
      expect(shown()).toEqual(['Item discarded.', 'Saved.']);
      pass(300);
      expect(shown()).toEqual([]);
    });

    it('does not start again for a pointer that passes over it', () => {
      start();
      const toast = show({ message: 'Item discarded.', action: undo });

      pass(3900);
      fireEvent.pointerMove(toast);
      pass(2000);
      expect(shown()).toEqual(['Item discarded.']);
      pass(200);
      expect(shown()).toEqual([]);
    });

    it('goes on while the keyboard is on the toast, and ends soon after it left', () => {
      start();
      show({ message: 'Item discarded.', action: undo });
      const button = screen.getByRole('button', { name: 'Undo' });
      button.focus();
      expect(button.matches(':focus-visible')).toBe(true);

      pass(61_000);
      expect(shown()).toEqual(['Item discarded.']);
      button.blur();
      pass(2100);
      expect(shown()).toEqual([]);
    });

    it('runs out while the learner is away, and does not start again when they are back', () => {
      start();
      show({ message: 'Item discarded.', action: undo });
      pass(2000);
      show({ message: 'Item archived.', action: undo });

      pass(1000);
      setHidden(true);
      pass(3100);
      expect(shown()).toEqual(['Item archived.']);
      setHidden(false);
      pass(1700);
      expect(shown()).toEqual(['Item archived.']);
      pass(300);
      expect(shown()).toEqual([]);
    });

    it.each([
      ['came while they were away', true, { message: 'Voice input is ready.' }],
      ['must be seen', false, { message: 'Could not save.', untilSeen: true }],
    ])('waits for the learner, for a toast that %s', (_, hidden, options) => {
      start();
      setHidden(hidden);
      show(options);
      const { message } = options;

      setHidden(true);
      pass(61_000);
      expect(shown()).toEqual([message]);
      // A look at the page on the way to another tab is not enough.
      setHidden(false);
      pass(200);
      setHidden(true);
      pass(61_000);
      expect(shown()).toEqual([message]);
      setHidden(false);
      pass(3900);
      expect(shown()).toEqual([message]);
      pass(200);
      expect(shown()).toEqual([]);
    });

    it('ends for the oldest when a third comes, so toasts never queue', () => {
      start();
      for (const word of ['One', 'Two', 'Three', 'Four']) {
        showToast({ message: word });
        pass(300);
      }
      expect(shown()).toEqual(['Three', 'Four']);

      // Also when they come at the same moment, before any of them is on screen.
      for (const word of ['Five', 'Six', 'Seven']) showToast({ message: word });
      pass(0);
      expect(shown()).toEqual(['Six', 'Seven']);
      pass(4100);
      expect(shown()).toEqual([]);
    });
  });
});
