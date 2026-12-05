import { screen, waitFor, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { renderTest } from '~/test/render';
import { failOnStrictReads } from '~/test/strict-reads';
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

/** Two sheets, the second opened from inside the first. */
function Stacked() {
  const [first, setFirst] = createSignal(false);
  const [second, setSecond] = createSignal(false);
  return (
    <>
      <button type="button" onClick={() => setFirst(true)}>
        Open
      </button>
      <Sheet open={first()} onOpenChange={setFirst} title="First">
        <button type="button" onClick={() => setSecond(true)}>
          Open second
        </button>
      </Sheet>
      <Sheet open={second()} onOpenChange={setSecond} title="Second">
        <button type="button" onClick={() => setFirst(false)}>
          Close first
        </button>
      </Sheet>
    </>
  );
}

type Step = 'closed' | 'open' | 'saved';

/** Sets the state of the `Derived` sheet from the test, outside any event, and flushes. */
let stepTo: (next: Step) => void = () => {};

/** A sheet whose `open` is worked out from other state, as a screen's often is. */
function Derived(props: { onOpenAutoFocus?: (event: Event) => void }) {
  const [step, setStep] = createSignal<Step>('closed');
  stepTo = (next) => {
    setStep(next);
    flush();
  };
  return (
    <>
      <button type="button" onClick={() => setStep('open')}>
        Open
      </button>
      <Sheet
        open={step() === 'open'}
        onOpenChange={(next) => setStep(next ? 'open' : 'closed')}
        title="Edit card"
        onOpenAutoFocus={props.onOpenAutoFocus}
      >
        <button type="button">Inside</button>
      </Sheet>
    </>
  );
}

/** Waits until the browser has drawn `count` frames. */
async function frames(count: number) {
  for (let drawn = 0; drawn < count; drawn++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
}

/** A direct child of <body>, removed when the test ends. */
function bodyPart(html = '') {
  const part = document.createElement('div');
  part.innerHTML = html;
  document.body.append(part);
  onTestFinished(() => part.remove());
  return part;
}

/** The direct child of <body> that holds `element`. */
const partOf = (element: Element) =>
  Array.from(document.body.children).find((part) => part.contains(element));

/** The sheet's backdrop: a portal puts it in <body> beside the dialog. */
const overlayOf = (dialog: Element) =>
  Array.from(document.body.children).find(
    (part) => part.hasAttribute('data-expanded') && !part.contains(dialog),
  );

/**
 * Opens the sheet from `opener` and waits until the sheet has moved focus inside, two
 * animation frames after it opens.
 */
async function openFrom(opener: HTMLElement) {
  await userEvent.click(opener);
  const dialog = await screen.findByRole('dialog');
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  return dialog;
}

describe('Sheet', () => {
  failOnStrictReads();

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
    await openFrom(opener);

    await userEvent.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenCalledWith(false);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('makes the rest of the page inert while open, so Tab cannot leave it', async () => {
    // Kobalte's focus trap lets Tab out when the sheet's last button is disabled.
    const toasts = bodyPart('<section data-kb-top-layer></section>');
    const announcer = bodyPart();
    announcer.setAttribute('data-live-announcer', 'true');
    const inertAlready = bodyPart();
    inertAlready.setAttribute('inert', '');
    const { container: page } = renderTest(() => <Harness />);
    const opener = screen.getByRole('button', { name: 'Open' });

    const dialog = await openFrom(opener);

    expect(page.hasAttribute('inert')).toBe(true);
    expect(partOf(dialog)?.hasAttribute('inert')).toBe(false);
    // An inert backdrop would let a click through to the page instead of closing the sheet.
    const overlay = overlayOf(dialog);
    expect(overlay).toBeDefined();
    expect(overlay?.hasAttribute('inert')).toBe(false);
    expect(toasts.hasAttribute('inert')).toBe(false);
    expect(announcer.hasAttribute('inert')).toBe(false);

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(opener));
    expect(page.hasAttribute('inert')).toBe(false);
    // Inert for its own reason: not the sheet's to change.
    expect(inertAlready.hasAttribute('inert')).toBe(true);
  });

  it('keeps the page inert until the last of two stacked sheets closes', async () => {
    const { container: page } = renderTest(() => <Stacked />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    const first = await screen.findByRole('dialog', { name: 'First' });
    await userEvent.click(within(first).getByRole('button', { name: 'Open second' }));
    await screen.findByRole('dialog', { name: 'Second' });

    expect(page.hasAttribute('inert')).toBe(true);
    expect(partOf(first)?.hasAttribute('inert')).toBe(true);

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(partOf(first)?.hasAttribute('inert')).toBe(false));
    expect(page.hasAttribute('inert')).toBe(true);

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(page.hasAttribute('inert')).toBe(false));
  });

  it('lets Tab reach the body of a sheet with only text, so the keyboard can scroll it', async () => {
    renderTest(() => (
      <Sheet open onOpenChange={() => {}} title="Shortcuts" textOnly>
        <p>Press C to capture.</p>
      </Sheet>
    ));
    const close = await screen.findByRole('button', { name: 'Close' });
    await waitFor(() => expect(document.activeElement).toBe(close));

    await userEvent.tab();

    // A named region, so a screen reader says what took focus.
    const body = screen.getByRole('region', { name: 'Shortcuts' });
    expect(document.activeElement).toBe(body);
    expect(body.contains(screen.getByText('Press C to capture.'))).toBe(true);
    expect(screen.getByRole('dialog').contains(body)).toBe(true);
  });

  it('closes from its close button', async () => {
    renderTest(() => <Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await screen.findByRole('dialog');

    await userEvent.click(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  describe('while its exit animation runs', () => {
    /** Sets the longest motion token, which caps the wait for exit animations. */
    const setLongestMotion = (value: string) =>
      document.documentElement.style.setProperty('--duration-very-slow', value);

    beforeEach(() => {
      // jsdom loads no tokens. Long enough that the cap never ends a wait during a test.
      setLongestMotion('60s');
    });

    afterEach(() => {
      document.documentElement.style.removeProperty('--duration-very-slow');
      vi.restoreAllMocks();
    });

    /**
     * Makes the dialog report one exit animation that ends when `finish` is called. Its length
     * is long enough that the wait never ends by its end time during a test, unless one is given.
     */
    function stubExitAnimation(endTime = 60_000) {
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
      const dialog = await openFrom(opener);

      await userEvent.keyboard('{Escape}');

      await waitFor(() => expect(document.activeElement).toBe(opener));
      // Still there a moment later: the sheet waits for its animation, up to the 60 s token.
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(dialog.isConnected).toBe(true);
      expect(dialog.closest('[inert]')).not.toBeNull();
      finish();
      await waitFor(() => expect(dialog.isConnected).toBe(false));
    });

    it('keeps a sheet that closed under a stacked one inert after the top one closes', async () => {
      const finish = stubExitAnimation();
      renderTest(() => <Stacked />);
      await userEvent.click(screen.getByRole('button', { name: 'Open' }));
      const first = await screen.findByRole('dialog', { name: 'First' });
      await userEvent.click(within(first).getByRole('button', { name: 'Open second' }));
      const second = await screen.findByRole('dialog', { name: 'Second' });

      await userEvent.click(within(second).getByRole('button', { name: 'Close first' }));
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(second.closest('[inert]')).not.toBeNull());

      // The first sheet is still on its way out: it takes no input.
      expect(first.isConnected).toBe(true);
      expect(first.closest('[inert]')).not.toBeNull();
      finish();
    });

    it('takes no focus when it closes before its first focus, two frames after it opens', async () => {
      const finish = stubExitAnimation();
      const onOpenAutoFocus = vi.fn();
      renderTest(() => <Derived onOpenAutoFocus={onOpenAutoFocus} />);
      const opener = screen.getByRole('button', { name: 'Open' });
      opener.focus();

      stepTo('open');
      const dialog = screen.getByRole('dialog');
      stepTo('closed');
      await frames(4);

      // A browser would also keep focus out of the closing sheet, which is inert; jsdom does not.
      expect(dialog.isConnected).toBe(true);
      expect(dialog.contains(document.activeElement)).toBe(false);
      expect(document.activeElement).toBe(opener);
      // The screen is not asked where to put the focus of a sheet that has closed.
      expect(onOpenAutoFocus).not.toHaveBeenCalled();
      finish();
    });

    it('still leaves the page when its open state is worked out as closed again', async () => {
      const finish = stubExitAnimation();
      renderTest(() => <Derived />);
      const dialog = await openFrom(screen.getByRole('button', { name: 'Open' }));
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(dialog.closest('[inert]')).not.toBeNull());

      // The state moves on while the sheet closes; `open` is false again.
      stepTo('saved');
      finish();

      await waitFor(() => expect(dialog.isConnected).toBe(false));
    });

    it('does not wait for looping animations such as a shimmer', async () => {
      stubExitAnimation(Number.POSITIVE_INFINITY);
      renderTest(() => <Harness />);
      await userEvent.click(screen.getByRole('button', { name: 'Open' }));
      const dialog = await screen.findByRole('dialog');

      await userEvent.keyboard('{Escape}');

      await waitFor(() => expect(dialog.isConnected).toBe(false), { timeout: 300 });
    });

    it('is removed once its exit animation would have ended, though a hidden tab paused it', async () => {
      // A paused animation never reports that it finished.
      stubExitAnimation(50);
      renderTest(() => <Harness />);
      await userEvent.click(screen.getByRole('button', { name: 'Open' }));
      const dialog = await screen.findByRole('dialog');

      await userEvent.keyboard('{Escape}');

      await waitFor(() => expect(dialog.isConnected).toBe(false), { timeout: 500 });
    });

    it('waits no longer than the longest motion token for a longer exit animation', async () => {
      // An exit that would run for a minute and never report that it finished.
      stubExitAnimation();
      setLongestMotion('50ms');
      renderTest(() => <Harness />);
      await userEvent.click(screen.getByRole('button', { name: 'Open' }));
      const dialog = await screen.findByRole('dialog');

      await userEvent.keyboard('{Escape}');

      await waitFor(() => expect(dialog.isConnected).toBe(false), { timeout: 500 });
    });

    it('does not wait when the motion tokens cannot be read, as the exit has no motion then', async () => {
      stubExitAnimation();
      setLongestMotion('none');
      renderTest(() => <Harness />);
      await userEvent.click(screen.getByRole('button', { name: 'Open' }));
      const dialog = await screen.findByRole('dialog');

      await userEvent.keyboard('{Escape}');

      await waitFor(() => expect(dialog.isConnected).toBe(false), { timeout: 300 });
    });

    it('lets a second close finish its own exit after a quick reopen', async () => {
      const exits: (() => void)[] = [];
      vi.spyOn(Element.prototype, 'getAnimations').mockImplementation(function (this: Element) {
        if (this.getAttribute('role') !== 'dialog') return [];
        const finished = new Promise<void>((resolve) => exits.push(resolve));
        return [{ effect: { getComputedTiming: () => ({ endTime: 60_000 }) }, finished }] as never;
      });
      renderTest(() => <Harness />);
      const opener = screen.getByRole('button', { name: 'Open' });
      await openFrom(opener);
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(exits).toHaveLength(1));
      await openFrom(opener);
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
