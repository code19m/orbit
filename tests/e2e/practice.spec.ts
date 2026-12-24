import { Rating } from '~/domain/model';
import {
  answer,
  draftCard,
  emptyInbox,
  exercise,
  expectCounted,
  goTo,
  inboxRow,
  noConnection,
  quickCapture,
  reachable,
  screenMessage,
  startPractice,
  startSession,
  summary,
  toast,
  waitingCards,
  wholeLabel,
} from './support/app';
import { practiseElsewhere } from './support/emulator';
import { expect, expectAccessible, settle, test } from './support/fixtures';

test('a captured word, rule and question are approved, then practised to the summary', async ({
  signedIn: page,
}) => {
  await quickCapture(page, 'why is the sky blue?');
  await quickCapture(page, 'present perfect tense');
  await quickCapture(page, 'serendipity');
  await goTo(page, 'Inbox');
  await inboxRow(page, 'why is the sky blue?').click();
  // Approve opens the item below, so they are approved oldest first, and practised in that order.
  for (const title of ['why is the sky blue?', 'present perfect tense', 'serendipity']) {
    await expect(draftCard(page, title)).toBeVisible();
    await page.getByRole('button', { name: 'Approve' }).click();
  }
  await expect(emptyInbox(page)).toBeVisible();

  // The word's two cards are siblings, so a session shows one of them.
  await goTo(page, 'Today');
  await expect(waitingCards(page, 'New')).toHaveText('3');
  await expect(waitingCards(page, 'Due')).toHaveText('0');
  await expectAccessible(page);
  await startSession(page);

  const card = page.getByRole('article');
  await expect(exercise(page)).toHaveText('Answer from memory');
  await expect(card.getByText('why is the sky blue?')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(card.getByText('A short answer to: why is the sky blue?')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Forgot' }).click();

  // The rule's prompt takes a typed answer; Enter shows it next to the right one.
  await expect(exercise(page)).toHaveText('Use the rule');
  const typed = page.getByRole('textbox', { name: 'Your answer' });
  await expect(typed).toBeFocused();
  await typed.fill('live');
  await typed.press('Enter');
  await expect(card.getByText('You wrote')).toBeVisible();
  await expect(card.getByText('A fact.')).toBeVisible();
  await page.getByRole('button', { name: 'Remembered' }).click();

  await expect(exercise(page)).toHaveText(
    /^(What does it mean in this sentence\?|Which word or phrase has this meaning\?)$/,
  );
  await answer(page, 'Remembered');

  // Forgot brought the question back, after the other cards.
  await expect(exercise(page)).toHaveText('Answer from memory');
  await expect(card.getByText('why is the sky blue?')).toBeVisible();
  await answer(page, 'Remembered');

  await expect(summary(page)).toBeFocused();
  // A card that came back counts once, by its first grade.
  await expectCounted(page, { cards: 3, remembered: 2 });
  await expect(page.getByRole('region', { name: 'Forgot' }).getByRole('listitem')).toHaveText([
    'why is the sky blue?',
  ]);
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Done' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
});

test.describe('with approved questions', () => {
  test.use({
    stored: {
      approved: [
        { text: 'why is the sky blue?' },
        { text: 'what is a noun?' },
        { text: 'how do tides work?' },
      ],
    },
  });

  test('Stop ends the session at once, and the cards not graded still wait', async ({
    signedIn: page,
    isMobile,
  }) => {
    await expect(waitingCards(page, 'New')).toHaveText('3');
    await startSession(page);
    // New cards come in the order they were approved.
    await expect(page.getByRole('article').getByText('why is the sky blue?')).toBeVisible();
    await answer(page, 'Remembered');
    await expect(page.getByRole('article').getByText('what is a noun?')).toBeVisible();

    // Escape is the laptop's key for Stop (screens.md §10).
    if (isMobile) await page.getByRole('button', { name: 'Stop' }).click();
    else await page.keyboard.press('Escape');

    await expect(summary(page)).toBeVisible();
    await expectCounted(page, { cards: 1, remembered: 1 });
    await page.getByRole('link', { name: 'Done' }).click();
    await expect(waitingCards(page, 'New')).toHaveText('2');
  });

  test('without a connection, grading waits and says why, and a session starts once back online', async ({
    signedIn: page,
    context,
  }) => {
    // Two trips offline, and a start that tries again for up to 15 seconds.
    test.slow();
    await startSession(page);
    await page.getByRole('button', { name: 'Show answer' }).click();
    const remembered = page.getByRole('button', { name: 'Remembered' });

    await context.setOffline(true);

    await expect(noConnection(page)).toBeVisible();
    await expect(remembered).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Forgot' })).toBeDisabled();
    await expect(page.getByText('No connection. Saving needs the internet.')).toBeVisible();

    await context.setOffline(false);

    await expect(noConnection(page)).toBeHidden();
    await expect(remembered).toBeEnabled();
    await remembered.click();
    await expect(page.getByRole('article').getByText('what is a noun?')).toBeVisible();
    await page.getByRole('button', { name: 'Stop' }).click();
    await page.getByRole('link', { name: 'Done' }).click();

    await context.setOffline(true);
    await startPractice(page).click();

    await expect(screenMessage(page, 'Could not start the session.')).toBeVisible();
    await expect(screenMessage(page, 'Check your connection and try again.')).toBeVisible();

    await context.setOffline(false);

    // It tries again for 15 seconds while Firestore reconnects (screens.md §7).
    await expect(page.getByRole('article').getByText('what is a noun?')).toBeVisible({
      timeout: 20_000,
    });
  });

  test('a card practised on another device meanwhile is skipped, and not counted', async ({
    signedIn: page,
    learner,
    approvedIds,
  }) => {
    await startSession(page);
    await expect(page.getByRole('article').getByText('why is the sky blue?')).toBeVisible();

    await practiseElsewhere(learner, approvedIds[0] ?? '', 'answer', Rating.Forgot);
    await answer(page, 'Remembered');

    const skipped = toast(
      page,
      'This card was practised on another device, so it is skipped here.',
    );
    await expect(skipped).toBeVisible();
    await expect(page.getByRole('article').getByText('what is a noun?')).toBeVisible();
    // The toast stands above the next card's bar.
    expect(await reachable(page.getByRole('button', { name: 'Show answer' }))).toBe(true);
    await expect(skipped).toBeVisible();
    await answer(page, 'Remembered');
    await expect(page.getByRole('article').getByText('how do tides work?')).toBeVisible();
    await answer(page, 'Remembered');

    await expect(summary(page)).toBeVisible();
    await expectCounted(page, { cards: 2, remembered: 2 });
  });

  test.describe('on the narrowest phone', () => {
    test.use({ viewport: { width: 320, height: 640 } });

    test('the grade and summary buttons show their whole labels', async ({ signedIn: page }) => {
      await startSession(page);
      await page.getByRole('button', { name: 'Show answer' }).click();
      for (const name of ['Forgot', 'Remembered']) {
        expect(await wholeLabel(page.getByRole('button', { name }))).toBe(true);
      }
      await page.getByRole('button', { name: 'Remembered' }).click();
      await expect(page.getByRole('article').getByText('what is a noun?')).toBeVisible();
      await page.getByRole('button', { name: 'Stop' }).click();

      await expect(summary(page)).toBeVisible();
      expect(await wholeLabel(page.getByRole('link', { name: 'Done' }))).toBe(true);
    });
  });

  test.describe('on a laptop', () => {
    test.skip(({ isMobile }) => isMobile, 'Laptops only');
    test.use({ viewport: { width: 1440, height: 900 } });

    test('the actions follow a short card, and a toast shows below them', async ({
      signedIn: page,
      learner,
      approvedIds,
    }) => {
      await startSession(page);
      const card = page.getByRole('article');
      const showAnswer = page.getByRole('button', { name: 'Show answer' });
      const boxes = async () => {
        await settle(page);
        const [cardBox, actionBox] = await Promise.all([
          card.boundingBox(),
          showAnswer.boundingBox(),
        ]);
        if (cardBox === null || actionBox === null) throw new Error('Not on screen');
        return { cardEnd: cardBox.y + cardBox.height, action: actionBox };
      };
      // Right under the card, closer than one button's height, not at the bottom of the window.
      const { cardEnd, action } = await boxes();
      expect(action.y - cardEnd).toBeGreaterThan(0);
      expect(action.y - cardEnd).toBeLessThan(action.height);
      // Nothing scrolls under them there, so the bar has no hairline. In a window shorter than
      // the card, the bar sticks to the bottom edge, with its hairline above the card that
      // scrolls under it.
      const hairline = () =>
        showAnswer.evaluate((button) => {
          const bar = button.parentElement as HTMLElement;
          return getComputedStyle(bar).borderTopColor !== 'rgba(0, 0, 0, 0)';
        });
      expect(await hairline()).toBe(false);
      await page.setViewportSize({ width: 1440, height: 200 });
      await expect.poll(hairline).toBe(true);
      const stuck = await showAnswer.evaluate((button) =>
        Math.round((button.parentElement as HTMLElement).getBoundingClientRect().bottom),
      );
      expect(stuck).toBe(200);
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect.poll(hairline).toBe(false);
      // Tab goes from the card to its actions.
      await expect(exercise(page)).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(showAnswer).toBeFocused();

      await practiseElsewhere(learner, approvedIds[0] ?? '', 'answer', Rating.Forgot);
      await answer(page, 'Remembered');
      const skipped = toast(
        page,
        'This card was practised on another device, so it is skipped here.',
      );
      await expect(skipped).toBeVisible();
      await expect(card.getByText('what is a noun?')).toBeVisible();

      // The toast stays at the bottom of the window, below the next card's actions: it covers
      // neither them nor the card.
      const next = await boxes();
      const toastBox = await skipped.boundingBox();
      expect(toastBox?.y).toBeGreaterThan(next.action.y + next.action.height);
    });
  });
});
