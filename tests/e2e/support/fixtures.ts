import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';
import { createLearner, deleteLearner, grantAccess, type Learner } from './emulator';

export { expect } from '@playwright/test';

/** How often {@link signIn} starts again when Google's gapi script does not arrive. */
const SIGN_IN_TRIES = 3;
/** How long one step of the popup may take before {@link signIn} starts again. */
const SIGN_IN_STEP_MS = 10_000;

/**
 * Signs in through the Auth emulator's Google popup, picking the learner's account. The caller
 * waits for the screen it expects next.
 *
 * Popup sign-in loads Google's gapi script twice: in the app, before the popup opens, and in
 * a helper frame that the emulator puts in the page, which hands the picked account to the app.
 * Now and then the browser never finishes one of those downloads (about 1 sign-in in 50 on a
 * developer machine), and the popup never opens or never closes. Then the page is reloaded and
 * sign-in starts again, with more time for the test. That usually works, but not always.
 */
export async function signIn(page: Page, learner: Learner): Promise<void> {
  for (let tries = 1; tries <= SIGN_IN_TRIES; tries++) {
    if (tries > 1) {
      base.info().setTimeout(base.info().timeout + 2 * SIGN_IN_STEP_MS);
      await page.reload();
    }
    const opened = page.waitForEvent('popup', { timeout: SIGN_IN_STEP_MS }).catch(() => null);
    await page.getByRole('button', { name: 'Continue with Google' }).click();
    const popup = await opened;
    if (popup === null) continue;

    // The accounts are listed before the script that makes them clickable has run.
    await popup.waitForLoadState();
    // The popup closes itself once the app has the account.
    const closed = popup.waitForEvent('close', { timeout: SIGN_IN_STEP_MS }).then(
      () => true,
      () => false,
    );
    await popup.getByText(learner.email).click();
    if (await closed) return;
    await popup.close();
  }
  throw new Error(`The sign-in popup did not finish in ${SIGN_IN_TRIES} tries.`);
}

interface Fixtures {
  /** Whether {@link Fixtures.learner} is on the allowlist. Set with `test.use({ access: false })`. */
  access: boolean;
  /** A new Google account for this test only, so tests never see each other's data. */
  learner: Learner;
  /** The page, signed in as the learner, on Today with its data loaded. */
  signedIn: Page;
}

export const test = base.extend<Fixtures>({
  access: [true, { option: true }],
  learner: async ({ access }, use) => {
    const learner = await createLearner();
    if (access) await grantAccess(learner);
    await use(learner);
    await deleteLearner(learner);
  },
  signedIn: async ({ page, learner }, use) => {
    await page.goto('/');
    await signIn(page, learner);
    await expect(page.getByRole('heading', { level: 2, name: 'Capture' })).toBeVisible();
    await use(page);
  },
});

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * Waits until nothing moves: a sheet or a toast that is still sliding in has colours that are
 * on their way, which axe would measure. Endless animations (shimmer) are left running.
 */
async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== 'running' ||
          animation.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY,
      ),
  );
}

/**
 * Checks the page as it is now against WCAG 2.2 AA with axe. `falsePositives` names rules that
 * do not apply to this state; the caller says why, and proves it in the test where it can.
 */
export async function expectAccessible(
  page: Page,
  options: { falsePositives?: readonly string[] } = {},
): Promise<void> {
  await settle(page);
  const { violations } = await new AxeBuilder({ page })
    .withTags(WCAG_22_AA)
    .disableRules([...(options.falsePositives ?? [])])
    .analyze();
  const report = violations.map(
    (violation) =>
      `${violation.id} (${violation.impact}): ${violation.help}\n${violation.nodes
        .map((node) => `  ${node.target.join(' ')}\n    ${node.failureSummary ?? ''}`)
        .join('\n')}`,
  );
  expect(report, 'axe found accessibility problems').toEqual([]);
}
