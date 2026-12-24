import {
  captureButton,
  captureSheet,
  draftCard,
  emptyInbox,
  navigation,
  noConnection,
  openInboxItem,
  quickCapture,
  quickCaptureField,
  toast,
} from './support/app';
import { expect, expectAccessible, test } from './support/fixtures';

test('an unknown address says so and leads to Today', async ({ signedIn: page }) => {
  await page.goto('/no-such-page');

  await expect(page.getByText('This page does not exist.')).toBeVisible();
  await expect(page.getByText('The address may be old or mistyped.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Go to Today' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
});

test.describe('in a short window, as a laptop’s page zoomed to 200%', () => {
  test.use({ viewport: { width: 683, height: 310 } });

  test('every link and the field of the capture sheet are in view', async ({ signedIn: page }) => {
    for (const name of ['Today', 'Inbox', 'Library', 'Settings']) {
      await expect(navigation(page).getByRole('link', { name })).toBeInViewport({ ratio: 1 });
    }
    await captureButton(page).click();
    const sheet = captureSheet(page);
    await expect(sheet.getByRole('textbox', { name: 'Text' })).toBeInViewport({ ratio: 1 });
    await expect(sheet.getByRole('button', { name: 'Save' })).toBeInViewport({ ratio: 1 });
  });
});

test.describe('without a connection', () => {
  test('Today keeps what was typed, waits to save, and saves once back online', async ({
    signedIn: page,
    context,
  }) => {
    await quickCaptureField(page).fill('serendipity');
    const save = page.getByRole('button', { name: 'Save', exact: true });

    await context.setOffline(true);

    await expect(noConnection(page)).toBeVisible();
    await expect(quickCaptureField(page)).toHaveAccessibleDescription(
      'No connection. Saving needs the internet.',
    );
    await expect(save).toBeDisabled();
    await captureButton(page).click();
    const sheet = captureSheet(page);
    await expect(sheet.getByText('No connection. Saving needs the internet.')).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Save' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    await context.setOffline(false);

    await expect(noConnection(page)).toBeHidden();
    await expect(quickCaptureField(page)).toHaveValue('serendipity');
    await save.click();
    await expect(toast(page, 'Saved. The AI is drafting the card.')).toBeVisible();
  });

  test('an Inbox item cannot be approved or changed until back online', async ({
    signedIn: page,
    context,
  }) => {
    await quickCapture(page, 'serendipity');
    await openInboxItem(page, 'serendipity');
    const approve = page.getByRole('button', { name: 'Approve' });

    await context.setOffline(true);

    await expect(noConnection(page)).toBeVisible();
    await expect(approve).toBeDisabled();
    await expect(approve).toHaveAccessibleDescription(
      'No connection. Approving needs the internet.',
    );
    // Editing the capture writes at once; edits to the card wait on the screen for Approve.
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Edit card' })).toBeEnabled();
    // Reading what is on screen still works.
    await expect(draftCard(page, 'serendipity')).toBeVisible();
    await page.getByRole('button', { name: 'More actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'Discard' })).toBeDisabled();
    await page.keyboard.press('Escape');

    await context.setOffline(false);

    await expect(noConnection(page)).toBeHidden();
    await approve.click();
    await expect(emptyInbox(page)).toBeVisible();
  });
});
