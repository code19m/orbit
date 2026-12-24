import type { Locator, Page } from '@playwright/test';
import {
  draftCard,
  goTo,
  libraryRows,
  openInboxItem,
  quickCapture,
  toast,
  waitingCards,
} from './support/app';
import { expect, expectAccessible, test } from './support/fixtures';

/** The Topics group in Settings. */
const topicGroup = (page: Page): Locator => page.getByRole('region', { name: 'Topics' });
/** Its rows, one per topic. The first is English, with what it holds. */
const topicRows = (page: Page): Locator =>
  page.getByRole('list', { name: 'Your topics' }).getByRole('listitem');
/** The topics to filter the Library by, or to choose for a card. */
const chips = (page: Page, row: 'Topic' | 'Topics'): Locator =>
  page.getByRole('group', { name: row }).getByRole('button');

test('a word is English; a question gets topics from the list in Settings, and no other', async ({
  signedIn: page,
}) => {
  await goTo(page, 'Settings');
  await expect(topicRows(page)).toHaveText([/^English/]);
  const name = topicGroup(page).getByRole('textbox', { name: 'New topic' });
  await name.fill('english');
  await name.press('Enter');
  await expect(topicGroup(page).getByText('You already have the topic English.')).toBeVisible();
  for (const topic of ['Physics', 'Networks']) {
    await name.fill(topic);
    await topicGroup(page).getByRole('button', { name: 'Add topic' }).click();
    await expect(name).toHaveValue('');
    await expect(name).toBeFocused();
  }
  await expect(topicRows(page)).toHaveText([/^English/, 'Networks', 'Physics']);
  await expectAccessible(page);

  await goTo(page, 'Today');
  await quickCapture(page, 'serendipity');
  await quickCapture(page, 'why do networks need physics?');
  await openInboxItem(page, 'serendipity');
  await expect(page.getByRole('group', { name: 'Topics' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve' }).click();

  // The AI suggested two of them, which come first; the learner keeps one.
  await expect(draftCard(page, 'why do networks need physics?')).toBeVisible();
  await expect(chips(page, 'Topics')).toHaveText(['Networks', 'Physics', 'English']);
  await page.getByRole('button', { name: 'Physics', pressed: true }).click();
  await expect(page.getByRole('button', { name: 'Networks', pressed: true })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Approve' }).click();

  await goTo(page, 'Today');
  await expect(waitingCards(page, 'New')).toHaveText('2');
  for (const [topic, count] of [
    ['Networks', '1'],
    ['English', '1'],
    ['All topics', '2'],
  ] as const) {
    await page.getByRole('button', { name: topic }).click();
    await expect(waitingCards(page, 'New')).toHaveText(count);
  }
});

test.describe('a list with a typo', () => {
  test.use({
    stored: {
      approved: [
        { text: 'why is the sky blue?', topics: ['Phisics', 'Work'] },
        { text: 'what is a noun?', topics: ['Work'] },
        { text: 'serendipity' },
      ],
    },
  });

  test('a topic is renamed, another is deleted, and the Library follows', async ({
    signedIn: page,
    isMobile,
  }) => {
    await goTo(page, 'Settings');
    await expect(topicRows(page)).toHaveText([/^English/, 'Phisics', 'Work']);

    await page.getByRole('button', { name: 'Rename Phisics' }).click();
    const rename = page.getByRole('dialog', { name: 'Rename topic' });
    const name = rename.getByRole('textbox', { name: 'Name' });
    await expect(name).toBeFocused();
    // In other capital letters, still the learner's own "Work".
    await name.fill('work');
    await name.press('Enter');
    await expect(rename.getByText('You already have the topic Work.')).toBeVisible();
    await name.fill('Physics');
    await rename.getByRole('button', { name: 'Save' }).click();
    await expect(rename).toBeHidden();
    await expect(topicGroup(page).getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
    await expect(topicRows(page)).toHaveText([/^English/, 'Physics', 'Work']);

    await page.getByRole('button', { name: 'Delete Work' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete the topic Work?' });
    await expect(confirm.getByText('2 items lose this topic. Their cards stay.')).toBeVisible();
    await expectAccessible(page);
    await confirm.getByRole('button', { name: 'Delete topic' }).click();

    await expect(toast(page, 'Topic deleted.')).toBeVisible();
    await expect(confirm).toBeHidden();
    await expect(topicRows(page)).toHaveText([/^English/, 'Physics']);
    await expect(page.getByRole('button', { name: 'Delete Physics' })).toBeFocused();

    // The question that lost its only topic gets another one from the list.
    await goTo(page, 'Library');
    await libraryRows(page).filter({ hasText: 'what is a noun?' }).click();
    await expect(page.getByText('No topics yet.')).toBeVisible();
    await page.getByRole('button', { name: 'Change topics' }).click();
    const sheet = page.getByRole('dialog', { name: 'Topics' });
    await expect(chips(page, 'Topics')).toHaveText(['English', 'Physics']);
    await expectAccessible(page);
    await sheet.getByRole('button', { name: 'English' }).click();
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByText('No topics yet.')).toBeHidden();

    // The filter has the new name and not the deleted topic; the items stay. After a reload,
    // all of it comes from the server.
    await page.goBack();
    await expect(libraryRows(page)).toHaveCount(3);
    await page.reload();
    // On a phone the filters wait behind Filters.
    if (isMobile) await page.getByRole('button', { name: 'Filters' }).click();
    await expect(chips(page, 'Topic')).toHaveText(['English', 'Physics']);
    await chips(page, 'Topic').filter({ hasText: 'Physics' }).click();
    await expect(libraryRows(page)).toHaveText([/^Question\s*why is the sky blue\?/]);
    await chips(page, 'Topic').filter({ hasText: 'English' }).click();
    await expect(libraryRows(page)).toHaveText([
      /^Word or phrase\s*serendipity/,
      /^Question\s*what is a noun\?/,
    ]);
  });
});

test.describe('topics from before the list', () => {
  test.use({
    stored: {
      approved: [
        { text: 'serendipity', oldTopic: 'Rare words' },
        { text: 'why is the sky blue?', oldTopic: 'Physics' },
      ],
    },
  });

  test('words move to English and the old topics go, without a step from the learner', async ({
    signedIn: page,
    isMobile,
  }) => {
    await goTo(page, 'Settings');
    await expect(topicRows(page)).toHaveText([/^English/]);
    await topicGroup(page).getByRole('textbox', { name: 'New topic' }).fill('Science');
    await topicGroup(page).getByRole('button', { name: 'Add topic' }).click();
    await expect(topicRows(page)).toHaveText([/^English/, 'Science']);

    // The filter reads what is stored: the word has English, and the question no topic.
    await goTo(page, 'Library');
    if (isMobile) await page.getByRole('button', { name: 'Filters' }).click();
    await expect(chips(page, 'Topic')).toHaveText(['English', 'Science']);
    const english = chips(page, 'Topic').filter({ hasText: 'English' });
    await english.click();
    await expect(libraryRows(page)).toHaveText([/^Word or phrase\s*serendipity/]);
    // Pressed again, the chip lets its filter go.
    await english.click();
    await libraryRows(page).filter({ hasText: 'why is the sky blue?' }).click();
    await expect(page.getByText('No topics yet.')).toBeVisible();
  });
});
