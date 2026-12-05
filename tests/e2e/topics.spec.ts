import type { Locator, Page } from '@playwright/test';
import { goTo, libraryRows, toast } from './support/app';
import { expect, expectAccessible, test } from './support/fixtures';

/** The rows of the Topics group in Settings, one per topic. */
const topicRows = (page: Page): Locator =>
  page.getByRole('list', { name: 'Your topics' }).getByRole('listitem');

test.use({
  stored: {
    approved: [
      { text: 'serendipity', topics: ['Travle', 'Work'] },
      { text: 'regard', topics: ['Work'] },
    ],
  },
});

test('a topic with a typo is renamed, another is deleted, and the Library follows', async ({
  signedIn: page,
  isMobile,
}) => {
  await goTo(page, 'Settings');
  await expect(topicRows(page)).toHaveText(['Travle', 'Work']);

  await page.getByRole('button', { name: 'Rename Travle' }).click();
  const rename = page.getByRole('dialog', { name: 'Rename topic' });
  const name = rename.getByRole('textbox', { name: 'Name' });
  await expect(name).toBeFocused();
  // In other capital letters, still the learner's own "Work".
  await name.fill('work');
  await name.press('Enter');
  await expect(rename.getByText('You already have the topic Work.')).toBeVisible();
  await name.fill('Travel');
  await rename.getByRole('button', { name: 'Save' }).click();
  await expect(rename).toBeHidden();
  const topics = page.getByRole('region', { name: 'Topics' });
  await expect(topics.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await expect(topicRows(page)).toHaveText(['Travel', 'Work']);

  await page.getByRole('button', { name: 'Delete Work' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete the topic Work?' });
  await expect(confirm.getByText('2 items lose this topic. Their cards stay.')).toBeVisible();
  await expectAccessible(page);
  await confirm.getByRole('button', { name: 'Delete topic' }).click();

  await expect(toast(page, 'Topic deleted.')).toBeVisible();
  await expect(confirm).toBeHidden();
  await expect(topicRows(page)).toHaveText(['Travel']);
  await expect(page.getByRole('button', { name: 'Delete Travel' })).toBeFocused();

  // The Library's filter has the new name and not the deleted topic; the items stay.
  await goTo(page, 'Library');
  // On a phone the filters wait behind Filters.
  if (isMobile) await page.getByRole('button', { name: 'Filters' }).click();
  const filter = page.getByRole('group', { name: 'Topic' });
  await expect(filter.getByRole('button')).toHaveText(['All topics', 'Travel']);
  await expect(libraryRows(page)).toHaveCount(2);
  await filter.getByRole('button', { name: 'Travel' }).click();
  await expect(libraryRows(page)).toHaveText([/^serendipity/]);
});
