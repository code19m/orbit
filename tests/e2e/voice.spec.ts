import {
  captureButton,
  captureSheet,
  goTo,
  inboxRow,
  libraryRows,
  quickCaptureField,
  toast,
} from './support/app';
import { expect, expectAccessible, test } from './support/fixtures';
import { SPEAKING, serveSpeechModel } from './support/speech';

test.use({
  permissions: ['microphone'],
  launchOptions: SPEAKING,
  stored: { approved: [{ text: 'serendipity' }] },
});

test('what is said comes into the field as it is spoken, each language in its own letters', async ({
  signedIn: page,
}) => {
  // Ten seconds of speech, three times, and a model of 36 MB.
  test.slow();
  await serveSpeechModel(page);
  const field = quickCaptureField(page);
  const form = page.locator('form', { has: field });
  const microphone = form.getByRole('button', { name: 'Speak instead of typing' });

  // The first time, the device needs the speech model.
  await microphone.click();
  await expect(form.getByText('36 MB')).toBeVisible();
  await expectAccessible(page);
  await form.getByRole('button', { name: 'Download voice input' }).click();
  await expect(toast(page, 'Voice input is ready.')).toBeVisible();

  await microphone.click();
  await expect(form.getByText('English, Uzbek, Russian')).toBeVisible();
  // The first words are there while the rest is still to be said.
  await expect(field).toHaveValue(/surpassed/);
  await expect(form.getByText('Listening')).toBeVisible();
  await expectAccessible(page);
  // It ends by itself when nobody goes on. The long "aah" before the question has left nothing.
  await expect(form.getByText('Listening')).toBeHidden({ timeout: 60_000 });
  await expect(field).toHaveValue(
    /^Has never been surpassed\. Bu Martellining \S+ yil ichidagi beshinchi \S+ Как это работает\?$/,
  );
  await field.press('Enter');
  await goTo(page, 'Inbox');
  await expect(inboxRow(page, 'yil ichidagi beshinchi')).toBeVisible();

  // Escape takes back what was said, and leaves the sheet open.
  await captureButton(page).click();
  const sheet = captureSheet(page);
  const text = sheet.getByRole('textbox', { name: 'Text' });
  await sheet.getByRole('button', { name: 'Speak instead of typing' }).first().click();
  await expect(text).toHaveValue(/surpassed/);
  await page.keyboard.press('Escape');
  await expect(text).toHaveValue('');
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');

  // A field in English listens for that. What sounds like another language is written down too:
  // here it is one, but a strong accent can sound like it.
  await goTo(page, 'Library');
  await libraryRows(page).filter({ hasText: 'serendipity' }).click();
  await page.getByRole('button', { name: 'Edit card' }).click();
  const meaning = page.getByRole('textbox', { name: 'Meaning in simple English' });
  await meaning.fill('');
  await page
    .locator('div', { has: meaning })
    .filter({ has: page.getByRole('button', { name: 'Speak instead of typing' }) })
    .last()
    .getByRole('button', { name: 'Speak instead of typing' })
    .click();
  await expect(page.getByText('English', { exact: true })).toBeVisible();
  await expect(meaning).toHaveValue(/^Has never been surpassed\. Bu Martellining /, {
    timeout: 20_000,
  });
});
