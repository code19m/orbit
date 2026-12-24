import {
  choose,
  draftCard,
  emptyInbox,
  goTo,
  inboxList,
  inboxRow,
  libraryRows,
  openInboxItem,
  quickCapture,
  reachable,
  screenMessage,
  startPractice,
  toast,
  waitingCards,
} from './support/app';
import { discardElsewhere } from './support/emulator';
import { expect, expectAccessible, settle, test } from './support/fixtures';

test('an empty Inbox says how to fill it', async ({ signedIn: page }) => {
  await goTo(page, 'Inbox');
  await expect(emptyInbox(page)).toBeVisible();
  await expect(
    page.getByText('Capture a word or a question, and its card appears here.'),
  ).toBeVisible();
  await expectAccessible(page);
});

test('approving opens the next item, then the list, and Today counts the new cards', async ({
  signedIn: page,
}) => {
  await quickCapture(page, 'why is the sky blue?');
  await quickCapture(page, 'serendipity');

  await goTo(page, 'Inbox');
  // Oldest first; each row says the kind, what the draft says and that it is ready.
  const rows = inboxList(page).getByRole('link');
  await expect(rows).toHaveText([
    /^Question\s*why is the sky blue\?\s*A short answer to: .*\s*Ready$/,
    /^Word or phrase\s*serendipity\s*serendipity \(uz\) · serendipity \(ru\)\s*Ready$/,
  ]);
  await expectAccessible(page);

  await inboxRow(page, 'why is the sky blue?').click();
  await expect(draftCard(page, 'why is the sky blue?')).toBeVisible();
  await expectAccessible(page);

  // The AI's level is chosen; the learner looks up what the levels mean, and changes it.
  await expect(page.getByRole('radio', { name: 'Recognize' })).toBeChecked();
  await page.getByRole('button', { name: 'About Level' }).click();
  const hint = page.getByRole('dialog', { name: 'About Level' });
  await expect(hint).toContainText('Master: you want to use or explain it');
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(hint).toBeHidden();
  await choose(page, 'Level', 'Master');

  await page.getByRole('button', { name: 'Approve' }).click();

  // The item below opens.
  await expect(draftCard(page, 'serendipity')).toBeVisible();
  await page.getByRole('button', { name: 'Approve' }).click();

  await expect(page).toHaveURL(/\/inbox$/);
  await expect(emptyInbox(page)).toBeVisible();
  // Approved items leave the history: Back does not return to them.
  await page.goBack();
  await expect(page).toHaveURL(/\/inbox$/);

  await goTo(page, 'Today');
  await expect(waitingCards(page, 'New')).toHaveText('2');
  await expect(startPractice(page)).toBeVisible();
  await expectAccessible(page);
});

test('a double click on Approve leaves the next card alone', async ({ signedIn: page }) => {
  // Two words, so that Approve stands in the same place on both.
  await quickCapture(page, 'serendipity');
  await quickCapture(page, 'ubiquitous');
  await goTo(page, 'Inbox');
  await expect(inboxRow(page, 'serendipity')).toHaveText(/Ready$/);
  await expect(inboxRow(page, 'ubiquitous')).toHaveText(/Ready$/);
  await inboxRow(page, 'serendipity').click();
  const approve = page.getByRole('button', { name: 'Approve' });
  await expect(approve).toBeEnabled();
  await settle(page);

  // The next card stays in its first moment, however slowly the test runs.
  const hold = await page.addStyleTag({
    content: '* { animation-play-state: paused !important; }',
  });
  await approve.click();
  await expect(draftCard(page, 'ubiquitous')).toBeVisible();
  await expect(approve).toBeEnabled();
  // The second click, where the pointer is.
  await page.mouse.down();
  await page.mouse.up();
  await hold.evaluate((style: Element) => style.remove());

  // The card is still there to be read, and its Approve works.
  await approve.click();
  await expect(emptyInbox(page)).toBeVisible();
});

test('Discard opens the list, and Undo brings the item back', async ({ signedIn: page }) => {
  await quickCapture(page, 'ephemeral');
  await openInboxItem(page, 'ephemeral');

  await page.getByRole('button', { name: 'More actions' }).click();
  const discard = page.getByRole('menuitem', { name: 'Discard' });
  await expect(discard).toBeVisible();
  // The open menu hides the page from screen readers with aria-hidden while it keeps focus:
  // Tab cannot leave it, so axe's aria-hidden-focus does not apply here.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('menu').and(page.locator(':focus-within'))).toBeVisible();
  await expectAccessible(page, { falsePositives: ['aria-hidden-focus'] });
  await discard.click();

  await expect(page).toHaveURL(/\/inbox$/);
  await expect(emptyInbox(page)).toBeVisible();
  await toast(page, 'Item discarded.').getByRole('button', { name: 'Undo' }).click();
  await expect(inboxRow(page, 'ephemeral')).toBeVisible();
});

test('Draft again asks the AI again and says when the card is ready', async ({
  signedIn: page,
}) => {
  await quickCapture(page, 'resilient');
  await goTo(page, 'Inbox');
  // Opened once its first draft is ready, so the item has nothing to announce yet.
  await expect(inboxRow(page, 'resilient')).toContainText('Ready');
  await inboxRow(page, 'resilient').click();
  await expect(draftCard(page, 'resilient')).toBeVisible();
  // What a screen reader hears: no status says it yet.
  const ready = page
    .getByRole('main')
    .getByRole('status')
    .filter({ hasText: 'The card is ready.' });
  await expect(ready).toHaveCount(0);

  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Draft again' }).click();

  await expect(ready).toHaveCount(1);
  await expect(draftCard(page, 'resilient')).toBeVisible();
});

test('a draft the AI could not write says why, and the learner writes the card instead', async ({
  signedIn: page,
}) => {
  // The fake AI fails every text that contains "[fail]", as a busy AI would.
  await quickCapture(page, 'stubborn [fail]');
  await goTo(page, 'Inbox');
  await expect(inboxRow(page, 'stubborn [fail]')).toContainText('The AI is busy.');

  await inboxRow(page, 'stubborn [fail]').click();

  const draft = page.getByRole('region', { name: 'Draft' });
  const approve = page.getByRole('button', { name: 'Approve' });
  await expect(draft.getByText('The AI is busy.')).toBeVisible();
  await expect(draft.getByText('Orbit tries again within a few minutes.')).toBeVisible();
  await expect(draft.getByRole('button', { name: 'Try again' })).toBeEnabled();
  await expect(approve).toBeDisabled();
  await expectAccessible(page);

  // The AI was to decide the kind, so the learner picks one first.
  await draft.getByRole('button', { name: 'Write it yourself' }).click();
  await expect(draft.getByText('Choose the kind of card to write.')).toBeVisible();
  await expect(approve).toHaveAccessibleDescription('Choose the kind of card first.');
  await choose(page, 'Kind', 'Question');
  await expect(draft.getByRole('textbox', { name: 'Question' })).toHaveValue('stubborn [fail]');
  await expect(approve).toHaveAccessibleDescription('Fix the card first. Write a short answer.');
  // Nothing is written yet, so the fields say nothing; Approve's hint names the first.
  await expect(draft.getByText('Write a short answer.', { exact: true })).toHaveCount(0);
  await draft.getByRole('textbox', { name: 'Short answer' }).fill('It does not give way.');
  await draft.getByRole('textbox', { name: 'Key point 1' }).fill('It keeps to its first idea.');
  await expect(draft.getByText('Your card is saved when you approve.')).toBeVisible();
  await expectAccessible(page);
  await approve.click();

  await expect(page).toHaveURL(/\/inbox$/);
  await expect(emptyInbox(page)).toBeVisible();
  await goTo(page, 'Library');
  await libraryRows(page).filter({ hasText: 'stubborn [fail]' }).click();
  await expect(page.getByText('It does not give way.')).toBeVisible();
  await expect(page.getByText('It keeps to its first idea.')).toBeVisible();
});

test('an item handled on another device says so', async ({ signedIn: page, learner }) => {
  await quickCapture(page, 'serendipity');
  await openInboxItem(page, 'serendipity');
  const itemId = new URL(page.url()).pathname.split('/').at(-1) ?? '';

  await discardElsewhere(learner, itemId);

  await expect(screenMessage(page, 'This item was handled on another device.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'This item was handled on another device.',
  );
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await page.getByRole('main').getByRole('link', { name: 'Back to Inbox' }).click();
  await expect(emptyInbox(page)).toBeVisible();

  // An old address of the item, opened later.
  await page.goto(`/inbox/${itemId}`);
  await expect(screenMessage(page, 'This item is no longer in the Inbox.')).toBeVisible();
});

test('the card is stored as the learner and the AI changed it, with the related word marked', async ({
  signedIn: page,
}) => {
  // A second item, so that approving opens it, with the toast over its screen.
  await quickCapture(page, 'serendipity');
  await quickCapture(page, 'ephemeral');
  await openInboxItem(page, 'serendipity');
  const draft = page.getByRole('region', { name: 'Draft' });
  const approve = page.getByRole('button', { name: 'Approve' });

  await draft.getByRole('button', { name: 'Edit card' }).click();
  await draft.getByRole('textbox', { name: 'Meaning in simple English' }).fill('A happy accident.');
  // The card's own term; the word family's members have the same label further down.
  const term = draft.getByRole('textbox', { name: 'Word or phrase' }).first();
  await term.fill('');
  await expect(approve).toBeDisabled();
  await expect(approve).toHaveAccessibleDescription(
    'Fix the card first. Write the word or phrase.',
  );
  await term.fill('serendipity');
  await expect(approve).toBeEnabled();
  await draft.getByRole('button', { name: 'Done' }).click();
  await expect(draft.getByText('A happy accident.')).toBeVisible();
  await expect(draft.getByText('Your changes are saved when you approve.')).toBeVisible();

  const composer = page.getByRole('textbox', { name: 'Ask about this card, or ask for a change' });
  const thread = page.getByRole('list', { name: 'Questions and changes' });
  await composer.fill('Is it formal?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(thread.getByText('About vocab: Is it formal?')).toBeVisible();
  await thread.getByRole('button', { name: 'Add to notes' }).click();
  await expect(draft.getByText('About vocab: Is it formal?')).toBeVisible();

  // The fake AI's change rewrites the notes, and only them.
  await composer.fill('Say where it comes from.');
  await page.getByRole('button', { name: 'Change the card' }).click();
  await expect(
    thread.getByText('The card was changed. The changed parts are highlighted.'),
  ).toBeVisible();
  await expect(draft.getByText('Changed as asked: Say where it comes from.')).toBeVisible();
  await expect(draft.getByText('Changed:', { exact: true })).toHaveCount(1);
  await expect(draft.getByText('A happy accident.')).toBeVisible();

  await page.getByRole('button', { name: 'Learn this too: serendipity family' }).click();
  await approve.click();

  const added = toast(page, 'Added 1 related word to your Inbox.');
  await expect(added).toBeVisible();
  await expect(draftCard(page, 'ephemeral')).toBeVisible();
  // The toast stands above the next item's bar.
  expect(await reachable(approve)).toBe(true);
  expect(await reachable(page.getByRole('button', { name: 'More actions' }))).toBe(true);
  await expect(added).toBeVisible();
  await goTo(page, 'Inbox');
  await expect(inboxRow(page, 'serendipity family')).toBeVisible();
  await goTo(page, 'Library');
  await libraryRows(page).filter({ hasText: 'serendipity' }).click();
  await expect(page.getByText('A happy accident.')).toBeVisible();
  await expect(page.getByText('Changed as asked: Say where it comes from.')).toBeVisible();
});
