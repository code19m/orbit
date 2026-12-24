import type { Locator } from '@playwright/test';
import { expect, expectAccessible, test } from './support/fixtures';

// The indicator is placed by the stylesheet from the chosen option's position, assuming the
// segments share the width equally. Only a real layout shows that it covers the chosen segment.
// The development gallery has controls with two, three and four options; the four wrap on a
// narrow phone.

/** How far the indicator's box is from the chosen segment's box, in pixels. */
const offset = (group: Locator) =>
  group.evaluate((root) => {
    const indicator = root.querySelector('[role="presentation"] > [role="presentation"]');
    const chosen = root.querySelector('[role="group"][data-checked]');
    if (!indicator || !chosen) return Number.POSITIVE_INFINITY;
    const a = indicator.getBoundingClientRect();
    const b = chosen.getBoundingClientRect();
    return Math.max(
      Math.abs(a.left - b.left),
      Math.abs(a.top - b.top),
      Math.abs(a.width - b.width),
      Math.abs(a.height - b.height),
    );
  });

const CONTROLS = ['New cards at once', 'Accent', 'Kind'];

test('the segmented-control indicator covers the chosen option', async ({ page }) => {
  await page.goto('/?gallery');
  const kind = page.getByRole('radiogroup', { name: 'Kind' });

  for (const width of [null, 320]) {
    if (width !== null) await page.setViewportSize({ width, height: 700 });
    for (const name of CONTROLS) {
      expect(await offset(page.getByRole('radiogroup', { name })), name).toBeLessThan(1);
    }
  }

  // After a slide to the far end of the longest control, on the narrow screen.
  await kind.getByText('Question').click();
  await expect(kind).not.toHaveAttribute('data-moving');
  expect(await offset(kind)).toBeLessThan(1);
  // The whole gallery, these controls included, on the narrow screen.
  await expectAccessible(page);
});

// WCAG 1.4.12: the text spacing a learner may set. On a 320 px phone some single words of the
// four-option control are then wider than their segment; they break instead of spilling.
test('a long word stays inside its segment with wider text spacing', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/?gallery');
  const kind = page.getByRole('radiogroup', { name: 'Kind' });
  await kind.waitFor();
  await page.addStyleTag({
    content:
      '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }',
  });

  const spill = await kind.evaluate((root) =>
    Math.max(
      ...[...root.querySelectorAll('[role="group"]')].map((segment) => {
        const text = document.createRange();
        text.selectNodeContents(segment.querySelector('label') as Node);
        const a = text.getBoundingClientRect();
        const b = segment.getBoundingClientRect();
        return Math.max(b.left - a.left, a.right - b.right);
      }),
    ),
  );
  expect(spill).toBeLessThan(0.5);
});
