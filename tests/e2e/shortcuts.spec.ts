import {
  captureSheet,
  draftCard,
  emptyInbox,
  openInboxItem,
  quickCapture,
  quickCaptureField,
} from './support/app';
import { expect, expectAccessible, test } from './support/fixtures';

// Keyboard shortcuts are for laptops (screens.md §10).
test.skip(({ isMobile }) => isMobile, 'Keyboard shortcuts are for laptops');

test('? lists the shortcuts', async ({ signedIn: page }) => {
  await page.keyboard.press('?');

  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('heading', { level: 3 })).toHaveText([
    'Anywhere',
    'Today',
    'Practice',
    'Inbox item',
  ]);
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
});

test('⌘K and C open the capture sheet, but C in a field is typing', async ({ signedIn: page }) => {
  const sheet = captureSheet(page);
  const text = sheet.getByRole('textbox', { name: 'Text' });

  await page.keyboard.press('ControlOrMeta+K');
  await expect(text).toBeFocused();
  await text.fill('ephemeral');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();

  // What was typed is kept for the next time the sheet opens.
  await page.keyboard.press('c');
  await expect(text).toHaveValue('ephemeral');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();

  await quickCaptureField(page).press('c');
  await expect(quickCaptureField(page)).toHaveValue('c');
  await expect(sheet).toBeHidden();
});

test('G then I, S or T goes to that screen', async ({ signedIn: page }) => {
  const title = page.getByRole('heading', { level: 1 });

  await page.keyboard.press('g');
  await page.keyboard.press('i');
  await expect(title).toHaveText('Inbox');
  await expect(page).toHaveURL(/\/inbox$/);

  await page.keyboard.press('g');
  await page.keyboard.press('s');
  await expect(title).toHaveText('Settings');

  await page.keyboard.press('g');
  await page.keyboard.press('t');
  await expect(title).toHaveText('Today');
});

test('⌘/Ctrl+Enter approves an Inbox item', async ({ signedIn: page }) => {
  await quickCapture(page, 'serendipity');
  await openInboxItem(page, 'serendipity');
  await expect(draftCard(page, 'serendipity')).toBeVisible();

  await page.keyboard.press('ControlOrMeta+Enter');

  await expect(page).toHaveURL(/\/inbox$/);
  await expect(emptyInbox(page)).toBeVisible();
});
