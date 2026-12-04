import { screen, waitFor } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderTest } from '~/test/render';
import { Sheet } from './Sheet';

function Harness(props: { onOpenChange?: (open: boolean) => void }) {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <Sheet
        open={open()}
        onOpenChange={(next) => {
          props.onOpenChange?.(next);
          setOpen(next);
        }}
        title="Edit card"
      >
        <button type="button">Inside</button>
      </Sheet>
    </>
  );
}

describe('Sheet', () => {
  it('opens as a dialog named by its title and moves focus into it', async () => {
    renderTest(() => <Harness />);
    expect(screen.queryByRole('dialog')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Open' }));

    const dialog = await screen.findByRole('dialog', { name: 'Edit card' });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });

  it('closes on Escape, leaves the page, and returns focus to the opener', async () => {
    const onOpenChange = vi.fn();
    renderTest(() => <Harness onOpenChange={onOpenChange} />);
    const opener = screen.getByRole('button', { name: 'Open' });
    await userEvent.click(opener);
    await screen.findByRole('dialog');

    await userEvent.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenCalledWith(false);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('closes from its close button', async () => {
    renderTest(() => <Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await screen.findByRole('dialog');

    await userEvent.click(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  describe('while its exit animation runs', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    /** Makes the dialog report one exit animation that ends when `finish` is called. */
    function stubExitAnimation(endTime = 350) {
      let finish = () => {};
      const finished = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const animation = {
        effect: { getComputedTiming: () => ({ endTime }) },
        finished,
      } as unknown as Animation;
      vi.spyOn(Element.prototype, 'getAnimations').mockImplementation(function (this: Element) {
        return this.getAttribute('role') === 'dialog' ? [animation] : [];
      });
      return () => finish();
    }

    it('stays on the page, ignores input, and has already returned focus', async () => {
      const finish = stubExitAnimation();
      renderTest(() => <Harness />);
      const opener = screen.getByRole('button', { name: 'Open' });
      await userEvent.click(opener);
      const dialog = await screen.findByRole('dialog');

      await userEvent.keyboard('{Escape}');

      await waitFor(() => expect(document.activeElement).toBe(opener));
      expect(dialog.isConnected).toBe(true);
      expect(dialog.closest('[inert]')).not.toBeNull();
      finish();
      await waitFor(() => expect(dialog.isConnected).toBe(false));
    });

    it('does not wait for looping animations such as a shimmer', async () => {
      stubExitAnimation(Number.POSITIVE_INFINITY);
      renderTest(() => <Harness />);
      await userEvent.click(screen.getByRole('button', { name: 'Open' }));
      const dialog = await screen.findByRole('dialog');

      await userEvent.keyboard('{Escape}');

      // Well under the 600 ms cap that applies when animations never report an end.
      await waitFor(() => expect(dialog.isConnected).toBe(false), { timeout: 300 });
    });

    it('lets a second close finish its own exit after a quick reopen', async () => {
      const exits: (() => void)[] = [];
      vi.spyOn(Element.prototype, 'getAnimations').mockImplementation(function (this: Element) {
        if (this.getAttribute('role') !== 'dialog') return [];
        const finished = new Promise<void>((resolve) => exits.push(resolve));
        return [{ effect: { getComputedTiming: () => ({ endTime: 350 }) }, finished }] as never;
      });
      renderTest(() => <Harness />);
      const opener = screen.getByRole('button', { name: 'Open' });
      const openAndWaitForFocus = async () => {
        await userEvent.click(opener);
        const dialog = await screen.findByRole('dialog');
        await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
      };
      await openAndWaitForFocus();
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(exits).toHaveLength(1));
      await openAndWaitForFocus();
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(exits).toHaveLength(2));

      // The first exit ending must not remove the sheet while the second one still plays.
      exits[0]?.();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(screen.queryByRole('dialog')).not.toBeNull();
      exits[1]?.();
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(document.activeElement).toBe(opener);
    });
  });
});
