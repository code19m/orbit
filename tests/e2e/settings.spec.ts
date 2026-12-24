import type { Locator, Page } from '@playwright/test';
import { choose, goTo, noConnection, openInboxItem, quickCapture, unsaved } from './support/app';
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

  await expect.poll(() => background(page)).not.toBe(light);
  const dark = await background(page);
  await expect(saved(page, 'Appearance')).toBeVisible();
  await expectAccessible(page);

  await page.reload();

  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked();
  expect(await background(page)).toBe(dark);
});

test('a memory target changes with the keyboard and stays after a reload', async ({ page }) => {
  const recognize = page.getByRole('spinbutton', { name: 'Recognize' });
  await expect(recognize).toHaveValue('85%');

  // Page Up moves ten steps; every key and the limits are unit-tested (Stepper.test.tsx).
  await recognize.press('PageUp');
  await expect(recognize).toHaveValue('95%');
  await expect(saved(page, 'Memory targets')).toBeVisible();

  await page.reload();

  await expect(recognize).toHaveValue('95%');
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
  // Three is the most a learner can have.
  await expect(page.getByRole('combobox', { name: 'Add a language' })).toHaveCount(0);

  await goTo(page, 'Today');
  await quickCapture(page, 'serendipity');
  await openInboxItem(page, 'serendipity');

  const card = page.getByRole('region', { name: 'Draft' });
  await expect(card.getByRole('term')).toHaveText(['Uzbek', 'German', 'Spanish']);
  await expect(card.getByText('serendipity (de)')).toBeVisible();
});

test('About me is saved and stays after a reload', async ({ page }) => {
  const aboutMe = page.getByRole('textbox', { name: 'About me' });

  await aboutMe.fill('I work as a nurse in Tashkent.');
  // When it saves (after a pause in typing, or on leaving the field) is unit-tested in
  // Settings.test.tsx.
  await aboutMe.press('Tab');

  await expect(saved(page, 'About me')).toBeVisible();
  await page.reload();
  await expect(aboutMe).toHaveValue('I work as a nurse in Tashkent.');
});

test('without a connection, changes wait and say why; signing out still works', async ({
  page,
  context,
}) => {
  await context.setOffline(true);

  await expect(noConnection(page)).toBeVisible();
  // Said once; each group's own reason is for screen readers only (Settings.test.tsx).
  const waiting = page.getByText('Saving and exporting need a connection.');
  await expect(waiting).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove Russian' })).toBeDisabled();
  await expect(page.getByRole('textbox', { name: 'About me' })).toBeDisabled();
  await expect(page.getByRole('radio', { name: '20', exact: true })).toBeDisabled();
  await expect(page.getByRole('spinbutton', { name: 'Recognize' })).toBeDisabled();
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Export all data' })).toBeDisabled();

  await context.setOffline(false);

  await expect(noConnection(page)).toBeHidden();
  await expect(waiting).toBeHidden();
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeEnabled();

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Sign out' }).click();

  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeDisabled();
  await expect(page.getByText('Signing in needs a connection.')).toBeVisible();
});

test('signing out asks first when it would lose what is not saved', async ({ page, context }) => {
  await goTo(page, 'Today');
  await context.setOffline(true);
  await quickCapture(page, 'serendipity');
  await expect(unsaved(page, '1 change')).toBeVisible();
  await goTo(page, 'Settings');

  await page.getByRole('button', { name: 'Sign out' }).click();

  const question = page.getByRole('dialog', { name: 'Sign out and lose 1 change?' });
  await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expectAccessible(page);
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(question).toBeHidden();

  await context.setOffline(false);

  // Nothing was lost, and nothing keeps the learner once it is saved.
  await expect(noConnection(page)).toBeHidden();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
});
