import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';

/**
 * What a learner sees and does, in the words of the screens (docs/screens.md). Specs use these
 * so they read like the product; a new screen adds its own here.
 */

/** The main navigation: the sidebar on laptops, the tab bar on phones. */
export const navigation = (page: Page): Locator => page.getByRole('navigation', { name: 'Main' });

/**
 * Goes to a screen with the navigation. The Inbox link's name starts with its badge
 * ("2 cards ready to check Inbox"), so the name is matched at its end.
 */
export async function goTo(page: Page, screen: 'Today' | 'Inbox' | 'Settings'): Promise<void> {
  await navigation(page)
    .getByRole('link', { name: new RegExp(`${screen}$`) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: screen })).toBeVisible();
}

/** A toast with exactly this message. */
export const toast = (page: Page, message: string): Locator =>
  page.getByRole('status', { name: message, exact: true });

/** The banner shown while the browser reports no connection (screens.md §2). */
export const noConnection = (page: Page): Locator =>
  page.getByRole('status').filter({
    hasText: 'No connection. Orbit will continue when you are back online.',
  });

/** One option of a segmented control, chosen as a learner does: by its label. */
export async function choose(page: Page, group: string, option: string): Promise<void> {
  await page.getByRole('radiogroup', { name: group }).getByText(option, { exact: true }).click();
  await expect(page.getByRole('radio', { name: option, exact: true })).toBeChecked();
}

// Today -------------------------------------------------------------------------------------

export const quickCaptureField = (page: Page): Locator =>
  page.getByRole('textbox', { name: 'Add a word, phrase or question' });

/** Saves `text` with Today's quick capture. The field empties once it is saved. */
export async function quickCapture(page: Page, text: string): Promise<void> {
  const field = quickCaptureField(page);
  await field.fill(text);
  await field.press('Enter');
  await expect(field).toHaveValue('');
}

// Capture -----------------------------------------------------------------------------------

/** The Capture button: in the sidebar on laptops (with ⌘K), in the header on phones. */
export const captureButton = (page: Page): Locator =>
  page.getByRole('button', { name: /^Capture/ });

export const captureSheet = (page: Page): Locator => page.getByRole('dialog', { name: 'Capture' });

// Inbox -------------------------------------------------------------------------------------

export const inboxList = (page: Page): Locator => page.getByRole('list', { name: 'Inbox items' });

/** An item's row in the Inbox list. Its name is the text, the kind and the draft state. */
export const inboxRow = (page: Page, text: string): Locator =>
  inboxList(page).getByRole('link', { name: text });

export const emptyInbox = (page: Page): Locator => page.getByText('Your Inbox is empty.');

/** The drafted card on an Inbox item, once the draft is ready: its title is a heading. */
export const draftCard = (page: Page, title: string): Locator =>
  page.getByRole('region', { name: 'Draft' }).getByRole('heading', { level: 3, name: title });

/** Opens an item from the Inbox list and waits for its draft. */
export async function openInboxItem(page: Page, text: string): Promise<void> {
  await goTo(page, 'Inbox');
  await inboxRow(page, text).click();
  await expect(draftCard(page, text)).toBeVisible();
}
