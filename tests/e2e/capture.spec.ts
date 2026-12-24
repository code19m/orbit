import {
  captureButton,
  captureSheet,
  choose,
  goTo,
  inboxList,
  inboxRow,
  openAsInstalledApp,
  toast,
} from './support/app';
import { expect, expectAccessible, test } from './support/fixtures';

test.describe('the capture sheet', () => {
  test('saves the text with its context and kind, then returns focus', async ({
    signedIn: page,
  }) => {
    await captureButton(page).click();
    const sheet = captureSheet(page);
    await expect(sheet.getByRole('textbox', { name: 'Text' })).toBeFocused();
    await expectAccessible(page);

    // Left to itself, the fake AI would draft this as a word.
    await sheet.getByRole('textbox', { name: 'Text' }).fill('the colour of the sky');
    await sheet.getByRole('button', { name: 'Add context' }).click();
    await sheet.getByRole('textbox', { name: 'Sentence' }).fill('She asked about the colour.');
    await sheet.getByRole('textbox', { name: 'Source' }).fill('Science class');
    await choose(page, 'Kind', 'Question');
    await sheet.getByRole('button', { name: 'Save' }).click();

    await expect(sheet).toBeHidden();
    await expect(captureButton(page)).toBeFocused();
    await expect(toast(page, 'Saved. The AI is drafting the card.')).toBeVisible();

    await goTo(page, 'Inbox');
    await expect(inboxRow(page, 'Question the colour of the sky')).toBeVisible();
    await inboxRow(page, 'the colour of the sky').click();
    const captured = page.getByRole('region', { name: 'Captured' });
    await expect(captured.getByText('“She asked about the colour.”')).toBeVisible();
    await expect(captured.getByText('Source: Science class')).toBeVisible();
    await expect(page.getByText('A short answer to: the colour of the sky')).toBeVisible();
  });

  test('Paste many saves one item per line', async ({ signedIn: page }) => {
    await captureButton(page).click();
    await captureSheet(page).getByRole('button', { name: 'Paste many' }).click();

    const sheet = page.getByRole('dialog', { name: 'Paste many' });
    const items = sheet.getByRole('textbox', { name: 'Items' });
    await expect(items).toBeFocused();
    await items.fill('ubiquitous\n\nephemeral\nresilient\n');
    await expect(sheet.getByText('3 items', { exact: true })).toBeVisible();
    await sheet.getByRole('button', { name: 'Save 3 items' }).click();

    await expect(sheet).toBeHidden();
    await expect(toast(page, 'Saved 3 items. The AI is drafting the cards.')).toBeVisible();
    await goTo(page, 'Inbox');
    // As they were pasted. A row starts with its kind once the AI has found it.
    await expect(inboxList(page).getByRole('link')).toHaveText([
      /^(Word or phrase)?\s*ubiquitous/,
      /^(Word or phrase)?\s*ephemeral/,
      /^(Word or phrase)?\s*resilient/,
    ]);
  });
});

test.describe('the share target', () => {
  const shared = new URLSearchParams({
    title: 'Word of the day',
    text: 'serendipity',
    url: 'https://example.com/words',
  });

  test('saves a share to the installed app on Android at once, and once only; Undo removes it', async ({
    signedIn: page,
  }) => {
    await openAsInstalledApp(page, 'android');
    await page.goto(`/capture?${shared}`);

    const status = page.getByRole('main').getByRole('status');
    await expect(status).toContainText('Saved to your Inbox.');
    await expect(status).toContainText('serendipity');
    await expectAccessible(page);
    // The share leaves the address, so a reload or Back shows the result and saves nothing.
    await expect(page).toHaveURL(/\/capture$/);
    await page.reload();
    await expect(status).toContainText('Saved to your Inbox.');

    await page.getByRole('link', { name: 'Open Inbox' }).click();
    await expect(inboxList(page).getByRole('link')).toHaveCount(1);
    await inboxRow(page, 'serendipity').click();
    await expect(
      page.getByRole('region', { name: 'Captured' }).getByRole('link', {
        name: 'https://example.com/words',
      }),
    ).toBeVisible();

    await page.goBack();
    await page.goBack();
    await expect(status).toContainText('Saved to your Inbox.');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(status).toContainText('Removed from your Inbox.');
    await page.getByRole('link', { name: 'Go to Today' }).click();
    await goTo(page, 'Inbox');
    await expect(page.getByText('Your Inbox is empty.')).toBeVisible();
  });

  test('saves what a link on a website sent only once the learner presses Save', async ({
    signedIn: page,
  }) => {
    // A browser tab, opened by a link that sends no referrer (rel="noreferrer").
    await page.goto(`/capture?${shared}`);

    const status = page.getByRole('main').getByRole('status');
    await expect(status).toContainText('Save this to your Inbox?');
    await expect(status).toContainText('serendipity');
    await expect(status).toContainText('Source: https://example.com/words');
    await expectAccessible(page);
    // Nothing is saved: not on arrival, not after a reload, which still asks.
    await expect(page).toHaveURL(/\/capture$/);
    await page.reload();
    await expect(status).toContainText('Save this to your Inbox?');
    await goTo(page, 'Inbox');
    await expect(page.getByText('Your Inbox is empty.')).toBeVisible();

    await page.goBack();
    await page.getByRole('button', { name: 'Save' }).click();
    // Save is gone: focus is on the line that says how the save went.
    await expect(status.getByText('Saved to your Inbox.')).toBeFocused();
    await page.getByRole('link', { name: 'Open Inbox' }).click();
    await expect(inboxList(page).getByRole('link')).toHaveCount(1);
    await expect(inboxRow(page, 'serendipity')).toBeVisible();
  });

  test('in the installed app on Android too, waits for Save when another page linked here', async ({
    signedIn: page,
  }) => {
    await openAsInstalledApp(page, 'android');
    await page.goto(`/capture?${shared}`, { referer: 'https://elsewhere.example/page' });

    await expect(page.getByRole('main').getByRole('status')).toContainText(
      'Save this to your Inbox?',
    );
    await expect(page.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  test('on a laptop, the installed app waits for Save, as a link may have opened it', async ({
    signedIn: page,
  }) => {
    // Chrome on a laptop opens a link to an installed app in the app, with no referrer when
    // the site sends none, so it looks like a share.
    await openAsInstalledApp(page, 'laptop');
    await page.goto(`/capture?${shared}`);

    await expect(page.getByRole('main').getByRole('status')).toContainText(
      'Save this to your Inbox?',
    );
    await goTo(page, 'Inbox');
    await expect(page.getByText('Your Inbox is empty.')).toBeVisible();
  });

  test('says when there was nothing to save', async ({ signedIn: page }) => {
    await page.goto('/capture?text=%20');

    await expect(page.getByRole('main').getByRole('status')).toHaveText(
      'There was nothing to save in what you shared.',
    );
    await expect(page.getByRole('link', { name: 'Go to Today' })).toBeVisible();
    await expectAccessible(page);
  });
});
