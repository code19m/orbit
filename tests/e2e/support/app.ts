import type { Locator, Page } from '@playwright/test';
import { expect, settle } from './fixtures';

/**
 * What a learner sees and does, in the words of the screens (docs/screens.md). Specs use these
 * so they read like the product; a new screen adds its own here.
 */

/**
 * Opens the next pages as the installed app on Android, as a share opens it, or on a laptop:
 * they match `(display-mode: standalone)`, and `navigator.userAgentData.platform` names the
 * platform, whatever the project's device. Playwright cannot install the app, and Chromium's
 * media emulation does not cover the display mode, so the page's media query answers it here.
 */
export async function openAsInstalledApp(page: Page, on: 'android' | 'laptop'): Promise<void> {
  await page.addInitScript(
    (platform) => {
      const matchMedia = window.matchMedia.bind(window);
      window.matchMedia = (query: string) =>
        matchMedia(query === '(display-mode: standalone)' ? 'all' : query);
      // Each read of userAgentData makes a new object, so the read itself is replaced.
      const read = Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgentData')?.get;
      Object.defineProperty(navigator, 'userAgentData', {
        get: () => {
          const hints: object | undefined = read?.call(navigator);
          return hints
            ? Object.defineProperty(hints, 'platform', { value: platform })
            : { platform };
        },
      });
    },
    on === 'android' ? 'Android' : 'macOS',
  );
}

/** The main navigation: the sidebar on laptops, the rail on tablets, the tab bar on phones. */
export const navigation = (page: Page): Locator => page.getByRole('navigation', { name: 'Main' });

/**
 * Goes to a screen with the navigation. The Inbox link's name starts with its badge
 * ("2 cards ready to check Inbox"), so the name is matched at its end.
 */
export async function goTo(
  page: Page,
  screen: 'Today' | 'Inbox' | 'Library' | 'Settings',
): Promise<void> {
  await navigation(page)
    .getByRole('link', { name: new RegExp(`${screen}$`) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: screen })).toBeVisible();
}

/**
 * A message shown in place of the screen's content, such as "Nothing matches.". A live region
 * says the same words to screen readers, so this finds the paragraph that is shown.
 */
export const screenMessage = (page: Page, message: string): Locator =>
  page.getByRole('main').getByRole('paragraph').filter({ hasText: message });

/** A toast with exactly this message. */
export const toast = (page: Page, message: string): Locator =>
  page.getByRole('status', { name: message, exact: true });

/**
 * Whether a tap on the button reaches it, at its top edge and at its middle, once nothing
 * moves: a toast stands above a screen's bottom bar, never over its buttons (DESIGN.md, Toast).
 */
export async function reachable(button: Locator): Promise<boolean> {
  await settle(button.page());
  return button.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const x = box.left + box.width / 2;
    return [box.top + 2, box.top + box.height / 2].every((y) =>
      element.contains(document.elementFromPoint(x, y)),
    );
  });
}

/**
 * Whether the button shows its whole label. A label wider than its box ends in an ellipsis
 * (src/ui/Button.module.css): then it scrolls wider than it shows.
 */
export async function wholeLabel(button: Locator): Promise<boolean> {
  return button.evaluate(async (element) => {
    // The label's width is the width it has in the app's font.
    await document.fonts.ready;
    // Not the picture of the key after it (Kbd).
    const label = element.querySelector(':scope > span:not([aria-hidden])');
    return label instanceof HTMLElement && label.scrollWidth <= label.clientWidth;
  });
}

/** The notice shown while there is no connection (screens.md §2). */
export const noConnection = (page: Page): Locator =>
  page.getByRole('status').filter({ hasText: /^No connection$/ });

/** The notice's count of the changes that this device keeps until it can save them. */
export const unsaved = (page: Page, count: string): Locator =>
  page.getByText(`${count} to save`, { exact: true });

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

/** An item's row in the Inbox list. Its name has the kind, the text and what the draft says. */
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

// Practice ----------------------------------------------------------------------------------

/** A number on the screen, by its label. */
const stat = (page: Page, label: string): Locator =>
  page
    .getByRole('main')
    .locator('dl > div')
    .filter({ has: page.getByRole('term').filter({ hasText: new RegExp(`^${label}$`) }) })
    .getByRole('definition');

/** Today's number of cards that wait under this label. */
export const waitingCards = (page: Page, label: 'Due' | 'New'): Locator => stat(page, label);

export const startPractice = (page: Page): Locator =>
  page.getByRole('button', { name: 'Start practice' });

/** Starts a session from Today and waits for its first card. */
export async function startSession(page: Page): Promise<void> {
  await startPractice(page).click();
  await expect(exercise(page)).toBeVisible();
}

/**
 * The card's first heading: what to do, such as "Answer from memory" (screens.md §7). The
 * answer can bring a heading of its own, such as the word.
 */
export const exercise = (page: Page): Locator =>
  page.getByRole('article').getByRole('heading', { level: 2 }).first();

/** Shows the answer of a self-graded card, then grades it. */
export async function answer(page: Page, grade: 'Forgot' | 'Remembered'): Promise<void> {
  await page.getByRole('button', { name: 'Show answer' }).click();
  await page.getByRole('button', { name: grade }).click();
}

export const summary = (page: Page): Locator =>
  page.getByRole('heading', { level: 2, name: 'Session done' });

/** What the summary counts: the cards practised, and how many of them were remembered. */
export async function expectCounted(
  page: Page,
  { cards, remembered }: { cards: number; remembered: number },
): Promise<void> {
  await expect(stat(page, cards === 1 ? 'Card' : 'Cards')).toHaveText(String(cards));
  await expect(stat(page, 'Remembered')).toHaveText(String(remembered));
}

// Library -----------------------------------------------------------------------------------

export const libraryList = (page: Page): Locator =>
  page.getByRole('list', { name: 'Library items' });

/** The rows of the Library list: each is a link to its item. */
export const libraryRows = (page: Page): Locator => libraryList(page).getByRole('link');

export const librarySearch = (page: Page): Locator =>
  page.getByRole('textbox', { name: 'Search the Library' });
