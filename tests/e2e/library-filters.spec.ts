import { goTo, libraryRows, librarySearch, screenMessage, toast } from './support/app';
import { expect, expectAccessible, test } from './support/fixtures';

test('an empty Library shows no filters', async ({ signedIn: page }) => {
  await goTo(page, 'Library');
  await expect(page.getByText('Your Library is empty.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Kind' })).toBeHidden();
  await expect(page.getByRole('button', { name: /^Filters/ })).toBeHidden();
});

test.describe('a word and a rule', () => {
  test.use({ stored: { approved: [{ text: 'serendipity' }, { text: 'present perfect tense' }] } });

  test('phones keep the filters behind Filters; clearing leaves focus at the top', async ({
    signedIn: page,
    isMobile,
  }) => {
    await goTo(page, 'Library');
    await expect(libraryRows(page)).toHaveCount(2);
    const filters = page.getByRole('button', { name: /^Filters/ });
    const kinds = page.getByRole('group', { name: 'Kind' });

    if (isMobile) {
      // The list starts right under the search.
      await expect(kinds).toBeHidden();
      await filters.click();
      await expect(filters).toHaveAttribute('aria-expanded', 'true');
    } else {
      await expect(filters).toBeHidden();
    }
    await kinds.getByRole('button', { name: 'Grammar' }).click();
    await expect(libraryRows(page)).toHaveText([/present perfect tense/]);
    if (isMobile) await expect(filters).toHaveAccessibleName('Filters, 1 chosen');
    await expectAccessible(page);

    // The button leaves with the empty list. On a phone, focus on the field would open the
    // keyboard over the list, so it goes to Filters beside it.
    await librarySearch(page).fill('volcano');
    await expect(screenMessage(page, 'Nothing matches.')).toBeVisible();
    await page.getByRole('button', { name: 'Clear search and filters' }).click();
    await expect(libraryRows(page)).toHaveCount(2);
    await expect(isMobile ? filters : librarySearch(page)).toBeFocused();

    // Without a search, the empty list and the filters would offer the same: one button is there.
    await kinds.getByRole('button', { name: 'Question' }).click();
    await expect(screenMessage(page, 'Nothing matches.')).toBeVisible();
    const clear = page.getByRole('button', { name: 'Clear filters' });
    await expect(clear).toHaveCount(1);
    await clear.click();
    await expect(libraryRows(page)).toHaveCount(2);

    // Restore takes away the toast of Archive, whose Undo would only restore again.
    await libraryRows(page).filter({ hasText: 'serendipity' }).click();
    await page.getByRole('button', { name: 'Archive' }).click();
    await expect(toast(page, 'Item archived.')).toBeVisible();
    await page.getByRole('button', { name: 'Restore' }).click();
    await expect(toast(page, 'Item restored.')).toBeVisible();
    await expect(toast(page, 'Item archived.')).toBeHidden();
  });
});

test.describe('a topic with as long a name as it can have', () => {
  const topic = 'Software architecture and system designs';
  test.use({
    viewport: { width: 320, height: 640 },
    stored: { approved: [{ text: 'why is the sky blue?', topics: [topic] }] },
  });

  test('fits the narrowest phone, in the filters and on its question', async ({
    signedIn: page,
  }) => {
    /** How much wider than the window the page is, so how far it scrolls sideways. */
    const sideways = () =>
      page.evaluate(() => {
        const { scrollWidth, clientWidth } = document.documentElement;
        return scrollWidth - clientWidth;
      });
    await goTo(page, 'Library');
    await page.getByRole('button', { name: /^Filters/ }).click();
    await page.getByRole('button', { name: topic }).click();
    expect(await sideways()).toBe(0);

    await libraryRows(page).click();
    await expect(page.getByRole('list', { name: 'Topics' })).toHaveText(topic);
    expect(await sideways()).toBe(0);
  });
});
