import { openAsInstalledApp } from './support/app';
import { expect, expectAccessible, signIn, test } from './support/fixtures';

test.describe('signed out', () => {
  test('shows Sign in, with what Orbit does', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Orbit');
    await expect(page.getByRole('heading', { level: 1, name: 'Orbit' })).toBeVisible();
    await expect(
      page.getByRole('list', { name: 'How Orbit works' }).getByRole('listitem'),
    ).toHaveText(['Capture', 'Check', 'Practise']);
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
    await expectAccessible(page);
  });

  test('opens the address it was given once signed in', async ({ page, learner }) => {
    // A share to the installed app on Android while signed out: it still saves at once after sign-in.
    await openAsInstalledApp(page, 'android');
    await page.goto('/capture?text=serendipity');
    await signIn(page, learner);
    const status = page.getByRole('main').getByRole('status');
    await expect(status).toContainText('Saved to your Inbox.');
    await expect(status).toContainText('serendipity');
  });
});

test.describe('signed in without access', () => {
  test.use({ access: false });

  test('says so, with the account, and lets the learner use another one', async ({
    page,
    learner,
  }) => {
    await page.goto('/');
    await signIn(page, learner);
    await expect(
      page.getByText('This account does not have access to this copy of Orbit.'),
    ).toBeVisible();
    await expect(page.getByText(learner.email)).toBeVisible();
    await expectAccessible(page);

    await page.getByRole('button', { name: 'Use another account' }).click();
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  });
});
