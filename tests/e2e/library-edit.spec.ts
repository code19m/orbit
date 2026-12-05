import { goTo, libraryRows, toast } from './support/app';
import { expect, expectAccessible, test } from './support/fixtures';

test.use({ stored: { approved: [{ text: 'serendipity' }] } });

test('a card is fixed in the Library, and Undo takes back a save or a cancel', async ({
  signedIn: page,
}) => {
  await goTo(page, 'Library');
  await libraryRows(page).filter({ hasText: 'serendipity' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'serendipity' })).toBeVisible();

  const editCard = page.getByRole('button', { name: 'Edit card' });
  // The card's own term: a related word has a "Word or phrase" field too.
  const term = page.getByRole('textbox', { name: 'Word or phrase' }).first();
  const uzbek = page.getByRole('textbox', { name: 'Uzbek', exact: true });
  const save = page.getByRole('button', { name: 'Save' });
  const shown = (text: string) => page.getByText(text, { exact: true });

  // The Inbox's editor, in place of the card: the learner starts in the first field.
  await editCard.click();
  await expect(term).toBeFocused();
  await expect(uzbek).toHaveValue('serendipity (uz)');

  // The Inbox's checks too: Save goes to the field to fix, and the bar says why.
  await term.fill('');
  await uzbek.fill('kutilmagan omad');
  await expect(page.getByText('Fix the card first. Write the word or phrase.')).toBeVisible();
  await save.click();
  await expect(term).toBeFocused();
  await term.fill('serendipity');
  await expectAccessible(page);
  await save.click();

  // Shown at once, and stored: a reload reads it from the server.
  await expect(shown('kutilmagan omad')).toBeVisible();
  await expect(editCard).toBeFocused();
  await expect(toast(page, 'Card saved.')).toBeVisible();
  await page.reload();
  await expect(shown('kutilmagan omad')).toBeVisible();

  // Cancel drops what was typed; Undo brings it back.
  await editCard.click();
  await uzbek.fill('omad');
  await page.keyboard.press('Escape');
  await expect(shown('kutilmagan omad')).toBeVisible();
  await toast(page, 'Changes discarded.').getByRole('button', { name: 'Undo' }).click();
  await expect(uzbek).toHaveValue('omad');

  // Undo of a save puts back the card it replaced.
  await save.click();
  await expect(shown('omad')).toBeVisible();
  await toast(page, 'Card saved.').getByRole('button', { name: 'Undo' }).click();
  await expect(shown('kutilmagan omad')).toBeVisible();
});
