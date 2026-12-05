import { navigation, quickCapture, quickCaptureField, toast } from './support/app';
import { expect, expectAccessible, test } from './support/fixtures';

test('a new learner sees what to do first, and no Inbox row', async ({ signedIn: page }) => {
  await expect(page.getByText('No cards yet.')).toBeVisible();
  await expect(
    page.getByText('Capture something to learn, then approve its card in the Inbox.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start' })).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('link')).toHaveCount(0);
  await expectAccessible(page);
});

test('quick capture saves, stays in the field, and Undo takes it back', async ({
  signedIn: page,
}) => {
  await quickCapture(page, 'serendipity');

  await expect(quickCaptureField(page)).toBeFocused();
  const saved = toast(page, 'Saved. The AI is drafting the card.');
  await expect(saved).toBeVisible();
  // A toast stays while the pointer is on it, so it is still there for Undo below.
  await saved.hover();
  // The fake AI drafts the card in the background; Today and the navigation count it.
  const inboxRow = page.getByRole('main').getByRole('link', { name: '1 card ready to check' });
  await expect(inboxRow).toBeVisible();
  await expect(
    navigation(page).getByRole('link', { name: '1 card ready to check Inbox' }),
  ).toBeVisible();

  await saved.getByRole('button', { name: 'Undo' }).click();

  await expect(inboxRow).toBeHidden();
  await expect(navigation(page).getByRole('link', { name: 'Inbox', exact: true })).toBeVisible();
});
