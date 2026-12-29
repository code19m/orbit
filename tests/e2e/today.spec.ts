import { navigation, quickCapture, quickCaptureField, startPractice, toast } from './support/app';
import { expect, expectAccessible, test } from './support/fixtures';

test('a new learner sees what to do first, and no Inbox', async ({ signedIn: page }) => {
  await expect(page.getByText('No cards yet.')).toBeVisible();
  await expect(
    page.getByText('Capture something to learn, then approve its card in the Inbox.'),
  ).toBeVisible();
  await expect(startPractice(page)).toHaveCount(0);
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
  // A toast stays while the keyboard's focus is on it, so it is still there for Undo below.
  await saved.getByRole('button', { name: 'Undo' }).focus();
  // The fake AI drafts the card in the background; Today shows it and the navigation counts it.
  const inbox = page.getByRole('region', { name: 'Inbox' });
  await expect(inbox.getByText('1 ready')).toBeVisible();
  await expect(inbox.getByRole('listitem')).toHaveText([/serendipity \(uz\)/]);
  await expectAccessible(page);
  await expect(
    navigation(page).getByRole('link', { name: '1 card ready to check Inbox' }),
  ).toBeVisible();

  await saved.getByRole('button', { name: 'Undo' }).click();

  await expect(inbox).toBeHidden();
  await expect(navigation(page).getByRole('link', { name: 'Inbox', exact: true })).toBeVisible();
});
