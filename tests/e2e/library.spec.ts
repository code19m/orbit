import type { Page } from '@playwright/test';
import { choose, goTo, libraryRows, librarySearch, screenMessage, toast } from './support/app';
import type { Approved } from './support/emulator';
import { expect, expectAccessible, test } from './support/fixtures';

/** A Library row by its title. */
const row = (page: Page, title: string) => libraryRows(page).filter({ hasText: title });

test.describe('a word, a rule and a question', () => {
  test.use({
    stored: {
      approved: [
        { text: 'serendipity' },
        { text: 'present perfect tense' },
        { text: 'why is the sky blue?' },
      ],
    },
  });

  test('search and filters live in the address, so a reload keeps them', async ({
    signedIn: page,
    isMobile,
  }) => {
    await goTo(page, 'Library');
    // Newest first, each with its kind, what the card says, its level and when it is next due.
    await expect(libraryRows(page)).toHaveText([
      /^Question\s*why is the sky blue\?\s*A short answer to: .*\s*Recognize\s*New$/,
      /^Grammar\s*present perfect tense\s*subject \+ verb\s*Recognize\s*New$/,
      /^Word or phrase\s*serendipity\s*serendipity \(uz\) · serendipity \(ru\)\s*Master\s*New$/,
    ]);
    await expectAccessible(page);

    const search = librarySearch(page);
    // "/" goes to the search on a laptop (screens.md §10).
    if (isMobile) await search.click();
    else await page.keyboard.press('/');
    await expect(search).toBeFocused();
    await page.keyboard.type('SKY');
    await expect(libraryRows(page)).toHaveText([/why is the sky blue\?/]);
    await expect(page).toHaveURL(/\/library\?q=SKY$/);
    await search.press('Escape');
    await expect(search).toHaveValue('');
    await expect(libraryRows(page)).toHaveCount(3);
    await expect(page).toHaveURL(/\/library$/);

    await search.fill('volcano');
    await expect(screenMessage(page, 'Nothing matches.')).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(libraryRows(page)).toHaveCount(3);

    const kinds = page.getByRole('group', { name: 'Kind' });
    // On a phone the filters wait behind Filters.
    if (isMobile) await page.getByRole('button', { name: 'Filters' }).click();
    await kinds.getByRole('button', { name: 'Grammar' }).click();
    await expect(page).toHaveURL(/\/library\?kind=grammar$/);
    await expect(libraryRows(page)).toHaveText([/present perfect tense/]);

    await page.reload();

    await expect(kinds.getByRole('button', { name: 'Grammar', pressed: true })).toBeVisible();
    await expect(libraryRows(page)).toHaveText([/present perfect tense/]);

    // Pressed again, the chip lets its filter go.
    await kinds.getByRole('button', { name: 'Grammar' }).click();
    await expect(page).toHaveURL(/\/library$/);
    await expect(libraryRows(page)).toHaveCount(3);
  });
});

test.describe('more items than one page', () => {
  const others: Approved[] = Array.from({ length: 30 }, (_, index) => ({
    text: `word ${index + 1}`,
    // The learner already has this topic; the item below does not.
    topics: index === 0 ? ["O'zbek"] : [],
  }));
  test.use({
    stored: { approved: [{ text: 'serendipity', level: 'recognize' }, ...others] },
  });

  test('an item changes its level, topics and state, and Back shows the same rows', async ({
    signedIn: page,
    isMobile,
  }) => {
    await goTo(page, 'Library');
    await expect(libraryRows(page)).toHaveCount(30);
    await page.getByRole('button', { name: 'Show more' }).click();
    await expect(libraryRows(page)).toHaveCount(31);
    await row(page, 'serendipity').click();

    await expect(page.getByRole('heading', { level: 2, name: 'serendipity' })).toBeVisible();
    const cards = page.getByRole('region', { name: 'Next review' }).locator('dl > div');
    await expect(cards).toHaveText([/^Word to meaning\s*New$/]);
    await expectAccessible(page);

    // Master adds the card that asks for the word.
    await choose(page, 'Level', 'Master');
    await expect(cards).toHaveText([/^Word to meaning\s*New$/, /^Meaning to word\s*New$/]);

    const sheet = page.getByRole('dialog', { name: 'Topics' });
    const chips = sheet.getByRole('group', { name: 'Topics' }).getByRole('button');
    await page.getByRole('button', { name: 'Change topics' }).click();
    const name = sheet.getByRole('textbox', { name: 'New topic' });
    await name.fill('Travel');
    await sheet.getByRole('button', { name: 'Add topic' }).click();
    // Another apostrophe and case: the learner's own "O'zbek", not a second topic.
    await name.fill('o‘zbek');
    await sheet.getByRole('button', { name: 'Add topic' }).click();
    await expect(chips).toHaveText(["O'zbek", 'Travel']);
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('list', { name: 'Topics' }).getByRole('listitem')).toHaveText([
      "O'zbek",
      'Travel',
    ]);

    const archived = page.getByText('This item is archived, so its cards are paused.');
    await page.getByRole('button', { name: 'Archive' }).click();
    await expect(archived).toBeVisible();
    await expect(cards).toHaveText([/Paused$/, /Paused$/]);
    await toast(page, 'Item archived.').getByRole('button', { name: 'Undo' }).click();
    await expect(archived).toBeHidden();
    await expect(cards).toHaveText([/New$/, /New$/]);
    await page.getByRole('button', { name: 'Archive' }).click();
    await page.getByRole('button', { name: 'Restore' }).click();
    await expect(toast(page, 'Item restored.')).toBeVisible();
    await expect(archived).toBeHidden();

    await page.goBack();

    // The rows of Show more, at the place the learner left: the row opened is still in view.
    await expect(libraryRows(page)).toHaveCount(31);
    await expect(row(page, 'serendipity')).toBeInViewport();
    await expect(row(page, 'serendipity')).toContainText('Master');

    // After a reload, all of it comes from the server: the learner has each topic once, and
    // the item has both.
    await page.reload();
    if (isMobile) await page.getByRole('button', { name: 'Filters' }).click();
    const topics = page.getByRole('group', { name: 'Topic' });
    await expect(topics.getByRole('button')).toHaveText(["O'zbek", 'Travel']);
    await topics.getByRole('button', { name: 'Travel' }).click();
    await expect(libraryRows(page)).toHaveText([/^Word or phrase\s*serendipity.*Master/]);
    await topics.getByRole('button', { name: "O'zbek" }).click();
    await expect(libraryRows(page)).toHaveText([
      /^Word or phrase\s*word 1\D/,
      /^Word or phrase\s*serendipity/,
    ]);
  });
});
