import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';
import {
  type Approved,
  createLearner,
  deleteLearner,
  grantAccess,
  type Learner,
  storeApproved,
} from './emulator';

export { expect } from '@playwright/test';

/** How often {@link signIn} starts again when a step of the popup gets stuck. */
const SIGN_IN_TRIES = 3;
/** How long one step of the popup may take before {@link signIn} starts again. */
const SIGN_IN_STEP_MS = 10_000;

/**
 * Signs in through the Auth emulator's Google popup, picking the learner's account. The caller
 * waits for the screen it expects next.
 *
 * Popup sign-in loads scripts from Google and other CDNs: Google's gapi in the app, before the
 * popup opens, and in a helper frame that the emulator puts in the page to hand the picked
 * account to the app; the popup's own page loads from unpkg.com. Now and then the browser never
 * finishes one of those downloads (about 1 desktop sign-in in 40 on a developer machine), and
 * a step never ends. Then the popup is closed, the page reloaded and sign-in starts again, with
 * the lost time given back to the test. Each retry is noted on the test as "sign-in retry".
 */
export async function signIn(page: Page, learner: Learner): Promise<void> {
  for (let tries = 1; ; tries++) {
    const started = Date.now();
    const stuck = await tryToSignIn(page, learner);
    if (stuck === null) return;

    const alert = page.getByRole('alert');
    const shown = (await alert.count()) > 0 ? await alert.first().textContent() : 'still busy';
    base.info().annotations.push({
      type: 'sign-in retry',
      description: `Try ${tries}: ${stuck}. The page showed: ${shown}`,
    });
    if (tries === SIGN_IN_TRIES) {
      throw new Error(`Sign-in did not finish in ${SIGN_IN_TRIES} tries: ${stuck}.`);
    }
    await page.reload();
    base.info().setTimeout(base.info().timeout + (Date.now() - started));
  }
}

/** Signs in once. Returns null when the app has the account, or else the step that got stuck. */
async function tryToSignIn(page: Page, learner: Learner): Promise<string | null> {
  const opened = page.waitForEvent('popup', { timeout: SIGN_IN_STEP_MS }).catch(() => null);
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  const popup = await opened;
  if (popup === null) return 'the popup did not open';

  let stuck = 'the popup did not load';
  try {
    // The accounts are listed before the script that makes them clickable has run.
    await popup.waitForLoadState('load', { timeout: SIGN_IN_STEP_MS });
    stuck = 'the account could not be picked';
    // The popup closes itself once the app has the account.
    const closed = popup.waitForEvent('close', { timeout: SIGN_IN_STEP_MS }).then(
      () => true,
      () => false,
    );
    await popup.getByText(learner.email).click({ timeout: SIGN_IN_STEP_MS });
    stuck = 'the popup did not close';
    if (await closed) return null;
  } catch {
    // `stuck` names the step that did not finish.
  }
  if (!popup.isClosed()) await popup.close();
  return stuck;
}

interface Fixtures {
  /** Whether {@link Fixtures.learner} is on the allowlist. Set with `test.use({ access: false })`. */
  access: boolean;
  /**
   * What the learner did before the test, stored without the screens, for tests about what
   * comes after it: items approved, oldest first. Set with
   * `test.use({ stored: { approved: [...] } })`. An object, not a list: Playwright would read
   * a list of two objects as a value and its options.
   */
  stored: { approved: readonly Approved[] };
  /** A new Google account for this test only, so tests never see each other's data. */
  learner: Learner;
  /** The ids of the approved items in {@link Fixtures.stored}, in the same order. */
  approvedIds: string[];
  /** The page, signed in as the learner, on Today with its data loaded. */
  signedIn: Page;
}

export const test = base.extend<Fixtures>({
  access: [true, { option: true }],
  stored: [{ approved: [] }, { option: true }],
  learner: async ({ access }, use) => {
    const learner = await createLearner();
    if (access) await grantAccess(learner);
    await use(learner);
    await deleteLearner(learner);
  },
  approvedIds: async ({ learner, stored }, use) => {
    const { approved } = stored;
    await use(approved.length > 0 ? await storeApproved(learner, approved) : []);
  },
  // What was stored is there before the app starts, so the first screen shows it.
  signedIn: async ({ page, learner, approvedIds: _stored }, use) => {
    await page.goto('/');
    await signIn(page, learner);
    await expect(page.getByRole('heading', { level: 2, name: 'Capture' })).toBeVisible();
    await use(page);
  },
});

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * Waits until nothing moves: a sheet or a toast that is still sliding in has colours that are
 * on their way, which axe would measure, and a place that is on its way. Endless animations
 * (shimmer) are left running.
 */
export async function settle(page: Page): Promise<void> {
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
