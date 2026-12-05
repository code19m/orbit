import type { Locator, Page } from '@playwright/test';
import { choose, goTo, noConnection, openInboxItem, quickCapture } from './support/app';
import { expect, expectAccessible, test } from './support/fixtures';

/** A group of Settings, by its title. */
const group = (page: Page, title: string): Locator => page.getByRole('region', { name: title });

/** The group's quiet status: "Saved" once its last change is stored. */
const saved = (page: Page, title: string): Locator =>
  group(page, title).getByRole('status').filter({ hasText: 'Saved' });

const background = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.beforeEach(async ({ signedIn: page }) => {
  await goTo(page, 'Settings');
  await expect(group(page, 'Account')).toBeVisible();
});

test('a new theme shows at once and stays after a reload', async ({ page }) => {
  await expectAccessible(page);
  const light = await background(page);

  await choose(page, 'Theme', 'Dark');

  await expect(page.getByText("Orbit stays dark, whatever your device's setting.")).toBeVisible();
  await expect.poll(() => background(page)).not.toBe(light);
  const dark = await background(page);
  await expect(saved(page, 'Appearance')).toBeVisible();
  await expectAccessible(page);

  await page.reload();

  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
  expect(await background(page)).toBe(dark);
});

test('a memory target steps by one, and by ten with Page Up and Page Down', async ({ page }) => {
  const recognize = page.getByRole('spinbutton', { name: 'Recognize' });
  await expect(recognize).toHaveValue('85%');

  await recognize.press('ArrowUp');
  await expect(recognize).toHaveValue('86%');
  await recognize.press('PageUp');
  await expect(recognize).toHaveValue('96%');
  // The highest target is 97%.
  await recognize.press('PageUp');
  await expect(recognize).toHaveValue('97%');
  await recognize.press('PageDown');
  await expect(recognize).toHaveValue('87%');
  await expect(saved(page, 'Memory targets')).toBeVisible();

  await page.reload();

  await expect(recognize).toHaveValue('87%');
  await expect(page.getByRole('spinbutton', { name: 'Master' })).toHaveValue('92%');
});

test('translation languages can be removed and added, and new drafts use them', async ({
  page,
}) => {
  const languages = page.getByRole('list', { name: 'Translation languages, in order' });
  await expect(languages.getByRole('listitem')).toHaveText([/Uzbek \(Latin script\)/, /Russian/]);

  await page.getByRole('button', { name: 'Remove Russian' }).click();
  await expect(languages.getByRole('listitem')).toHaveText([/Uzbek \(Latin script\)/]);
  await page.getByRole('combobox', { name: 'Add a language' }).selectOption('German');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(languages.getByRole('listitem')).toHaveText([/Uzbek \(Latin script\)/, /German/]);
  await expect(saved(page, 'Translations')).toBeVisible();
  await page.getByRole('combobox', { name: 'Add a language' }).selectOption('Spanish');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(
    page.getByText('You can have up to 3 languages. Remove one to add another.'),
  ).toBeVisible();

  await goTo(page, 'Today');
  await quickCapture(page, 'serendipity');
  await openInboxItem(page, 'serendipity');

  const card = page.getByRole('region', { name: 'Draft' });
  await expect(card.getByRole('term')).toHaveText(['Uzbek', 'German', 'Spanish']);
  await expect(card.getByText('serendipity (de)')).toBeVisible();
});

test('About me is saved when the learner leaves the field', async ({ page }) => {
  const aboutMe = page.getByRole('textbox', { name: 'About me' });

  await aboutMe.fill('I work as a nurse in Tashkent.');
  await aboutMe.press('Tab');

  // A pause in typing saves after 1 s; leaving the field saves at once.
  await expect(saved(page, 'About me')).toBeVisible({ timeout: 900 });
  await page.reload();
  await expect(aboutMe).toHaveValue('I work as a nurse in Tashkent.');
});

test('without a connection, changes wait and say why; signing out still works', async ({
  page,
  context,
}) => {
  await context.setOffline(true);

  await expect(noConnection(page)).toBeVisible();
  for (const title of ['Translations', 'About me', 'Practice', 'Memory targets', 'Appearance']) {
    await expect(
      group(page, title).getByText('No connection. Saving needs the internet.'),
    ).toBeVisible();
  }
  await expect(
    group(page, 'Your data').getByText('No connection. Exporting needs the internet.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove Russian' })).toBeDisabled();
  await expect(page.getByRole('textbox', { name: 'About me' })).toBeDisabled();
  await expect(page.getByRole('radio', { name: '20 min' })).toBeDisabled();
  await expect(page.getByRole('spinbutton', { name: 'Recognize' })).toBeDisabled();
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Export all data' })).toBeDisabled();

  await context.setOffline(false);

  await expect(noConnection(page)).toBeHidden();
  await expect(page.getByText('No connection. Saving needs the internet.')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeEnabled();

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Sign out' }).click();

  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeDisabled();
  await expect(page.getByText('No connection. Signing in needs the internet.')).toBeVisible();
});
