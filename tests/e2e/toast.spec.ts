import type { Page } from '@playwright/test';
import { toast } from './support/app';
import { expect, test } from './support/fixtures';

/** DESIGN.md, Toast: a toast sits this far above a screen's bottom bar (`--space-3`). */
const GAP = 12;

const MESSAGE = 'Saved to Inbox.';

interface Placement {
  /** The toast stands clear of the bar by at least the gap, allowing 1 px of rounding. */
  clear: boolean;
  /** A tap on each of the bar's buttons, at its top edge and at its middle, reaches it. */
  reachable: boolean;
}

/**
 * Checks the toast against the gallery's bottom bar: the sticky box that holds the Add line or
 * Remove line button. With `press`, it first presses that bar button, then checks each drawn
 * frame for `frames` frames, so a toast that passes over the bar on its way shows. A toast
 * that has gone counts as not clear: it can no longer prove anything.
 */
function placements(page: Page, options: { press?: string; frames?: number } = {}) {
  return page.evaluate(
    async ({ message, gap, press, frames }) => {
      const buttons = () => [...document.querySelectorAll('button')];
      const check = (): Placement => {
        const shown = [...document.querySelectorAll('[role="status"]')].find((status) =>
          status.textContent?.startsWith(message),
        );
        let bar = buttons().find((button) =>
          /^(Add|Remove) line$/.test(button.textContent?.trim() ?? ''),
        )?.parentElement;
        while (bar && getComputedStyle(bar).position !== 'sticky') bar = bar.parentElement;
        if (!shown || !bar) return { clear: false, reachable: false };
        const barTop = bar.getBoundingClientRect().top;
        const reachable = [...bar.querySelectorAll('button')].every((button) => {
          const box = button.getBoundingClientRect();
          const x = box.left + box.width / 2;
          return [box.top + 2, box.top + box.height / 2].every((y) =>
            button.contains(document.elementFromPoint(x, y)),
          );
        });
        return { clear: shown.getBoundingClientRect().bottom <= barTop - gap + 1, reachable };
      };
      buttons()
        .find((button) => button.textContent?.trim() === press)
        ?.click();
      const seen: Placement[] = [];
      for (let frame = 0; frame < frames; frame++) {
        // Checked just after the frame is drawn: a bar measures its new size late in the
        // frame (a ResizeObserver), after animation-frame callbacks, and before the drawing.
        await new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn)));
        seen.push(check());
      }
      return seen;
    },
    { message: MESSAGE, gap: GAP, press: options.press, frames: options.frames ?? 1 },
  );
}

const CLEAR: Placement = { clear: true, reachable: true };

// jsdom computes no CSS, so this is where the region's lift above the bar is checked. The
// component gallery (development builds) has a bottom bar to switch on.
test('a toast stays above a bottom bar and clear of its buttons, also while the bar grows', async ({
  page,
}) => {
  await page.goto('/?gallery');
  await page.getByText('Bottom bar', { exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Bottom bar' })).toBeChecked();

  // The bar's own Show toast button: the toast shows above the bar that was tapped.
  await page.getByRole('button', { name: 'Show toast' }).last().click();
  await expect(toast(page, MESSAGE)).toBeVisible();
  // It rises in, so wait for it to settle.
  await expect.poll(() => placements(page)).toEqual([CLEAR]);

  // A second line makes the bar taller. The toast moves up at once: it is clear of the bar in
  // every frame (about half a second), not only once it has arrived.
  const frames = await placements(page, { press: 'Add line', frames: 30 });
  await expect(page.getByText('A second line makes the bar taller.')).toBeVisible();
  expect(frames).toEqual(Array(30).fill(CLEAR));
});

// Kobalte's toast takes the focus from a tap. The next key would make it the keyboard's focus,
// which keeps a toast on screen.
test('a tapped toast leaves when its time is up, and quick ones do not queue', async ({
  page,
  isMobile,
}) => {
  await page.clock.install();
  await page.goto('/?gallery');
  const show = page.getByRole('button', { name: 'Show toast' }).first();

  await show.click();
  const beside = { position: { x: 24, y: 24 } };
  if (isMobile) await toast(page, MESSAGE).tap(beside);
  else await toast(page, MESSAGE).click(beside);
  await expect(show).toBeFocused();
  await page.keyboard.press('Shift');
  await page.clock.runFor(6500);
  await expect(toast(page, MESSAGE)).toHaveCount(0);

  for (let i = 0; i < 5; i++) await show.click();
  await expect(toast(page, MESSAGE)).toHaveCount(2);
  await page.clock.runFor(6500);
  await expect(toast(page, MESSAGE)).toHaveCount(0);
});
