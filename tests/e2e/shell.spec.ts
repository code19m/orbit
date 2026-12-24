import {
  captureButton,
  captureSheet,
  emptyInbox,
  goTo,
  inboxList,
  inboxRow,
  navigation,
  noConnection,
  openInboxItem,
  quickCapture,
  toast,
  unsaved,
  waitingCards,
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
  test('a capture is kept on the device, and saved by the next visit once back online', async ({
    signedIn: page,
    context,
  }) => {
    // The development server cannot give a screen's code later on.
    await goTo(page, 'Inbox');
    await goTo(page, 'Today');
    await context.setOffline(true);
    await expect(noConnection(page)).toBeVisible();

    await quickCapture(page, 'serendipity');

    await expect(toast(page, 'Saved on this device.')).toBeVisible();
    await expect(unsaved(page, '1 change')).toBeVisible();
    await goTo(page, 'Inbox');
    await expect(inboxRow(page, 'serendipity')).toContainText('Waiting for a connection.');
    await expectAccessible(page);

    // The app is closed before the connection is back.
    await page.goto('about:blank');
    await context.setOffline(false);
    await page.goto('/inbox');

    await expect(inboxRow(page, 'serendipity')).toContainText('serendipity (uz)');
    await expect(noConnection(page)).toBeHidden();
    await expect(inboxList(page).getByRole('link')).toHaveCount(1);
  });

  test('an approved card leaves the Inbox at once, and is ready to practise once back online', async ({
    signedIn: page,
    context,
  }) => {
    await quickCapture(page, 'serendipity');
    await openInboxItem(page, 'serendipity');
    await context.setOffline(true);
    await expect(noConnection(page)).toBeVisible();
    // An edit still goes to the server first.
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeDisabled();
    await expect(page.getByText('Editing needs a connection.')).toBeVisible();

    await page.getByRole('button', { name: 'Approve' }).click();

    await expect(emptyInbox(page)).toBeVisible();
    await expect(unsaved(page, '1 change')).toBeVisible();

    await context.setOffline(false);

    await expect(noConnection(page)).toBeHidden();
    await goTo(page, 'Today');
    // Today counts the cards that the server has.
    await expect(waitingCards(page, 'New')).toHaveText('1');
  });
});
