import { screen, waitFor, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import { PartialSaveError } from '~/data/batch';
import { captureItem, captureMany, removeItem } from '~/data/items';
import type { UserStore } from '~/data/store';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { AppContext, type AppServices } from '~/features/context';
import type { DevicePrefs } from '~/platform';
import { NOW } from '~/test/cards';
import { renderTest } from '~/test/render';
import { failOnStrictReads } from '~/test/strict-reads';
import { clearToasts, ToastRegion } from '~/ui';
import { CaptureSheet } from './CaptureSheet';

vi.mock('~/data/items', () => ({
  captureItem: vi.fn(),
  captureMany: vi.fn(),
  removeItem: vi.fn(),
}));

function setup() {
  const [online, setOnline] = createSignal(true);
  const [open, setOpen] = createSignal(false);
  const store = { uid: 'u1' } as UserStore;
  renderTest(() => {
    const app: AppServices = {
      account: () => ({ uid: 'u1', name: 'Kim', email: null, photoUrl: null }),
      store,
      now: () => NOW,
      clock: () => NOW,
      online,
      prefs: {} as DevicePrefs,
      ai: {} as AiClient,
      settings: () => DEFAULT_SETTINGS,
      topics: () => [],
      inbox: () => [],
      practice: {} as AppServices['practice'],
      signOut: async () => {},
      showTheme: () => {},
    };
    return (
      <AppContext value={app}>
        <button type="button" onClick={() => setOpen(true)}>
          Open capture
        </button>
        <CaptureSheet open={open()} onOpenChange={setOpen} />
        <ToastRegion />
      </AppContext>
    );
  });
  return { store, setOnline };
}

const opener = () => screen.getByRole('button', { name: 'Open capture' });
const dialog = () => screen.getByRole('dialog');
const field = (name: string) => within(dialog()).getByRole('textbox', { name });
const saveButton = (name: string | RegExp = 'Save') =>
  within(dialog()).getByRole('button', { name }) as HTMLButtonElement;

/** Opens the sheet and waits until focus is in it. */
async function openSheet(user: ReturnType<typeof userEvent.setup>) {
  await user.click(opener());
  await screen.findByRole('dialog', { name: 'Capture' });
  await waitFor(() => expect(document.activeElement).toBe(field('Text')));
}

beforeEach(() => {
  vi.mocked(captureItem).mockResolvedValue('item-1');
  vi.mocked(removeItem).mockResolvedValue();
});
afterEach(() => clearToasts());
failOnStrictReads();

describe('CaptureSheet: one item', () => {
  it('opens with focus in the text, Enter saves, and focus returns to the opener', async () => {
    const { store } = setup();
    const user = userEvent.setup();
    await openSheet(user);

    await user.type(field('Text'), 'take for granted{Enter}');

    expect(vi.mocked(captureItem)).toHaveBeenCalledWith(
      store,
      { text: 'take for granted', source: 'text', context: {}, kind: null },
      NOW,
    );
    expect(await screen.findByText('Saved. The AI is drafting the card.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener());

    // The next capture starts empty.
    await openSheet(user);
    expect((field('Text') as HTMLInputElement).value).toBe('');
  });

  it('stores the context and the chosen kind with the capture', async () => {
    setup();
    const user = userEvent.setup();
    await openSheet(user);

    await user.type(field('Text'), 'present perfect');
    await user.click(within(dialog()).getByRole('button', { name: 'Add context' }));
    await user.type(field('Sentence'), '  I have lived here since 2020. ');
    await user.type(field('Source'), 'Grammar in Use');
    await user.click(within(dialog()).getByRole('radio', { name: 'Grammar' }));
    await user.click(saveButton());

    expect(vi.mocked(captureItem)).toHaveBeenCalledWith(
      expect.anything(),
      {
        text: 'present perfect',
        source: 'text',
        context: { sentence: 'I have lived here since 2020.', source: 'Grammar in Use' },
        kind: 'grammar',
      },
      NOW,
    );

    // The next capture is back to the defaults.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await openSheet(user);
    const auto = within(dialog()).getByRole('radio', { name: 'Let the AI decide' });
    expect((auto as HTMLInputElement).checked).toBe(true);
  });

  it('Undo removes the saved item', async () => {
    setup();
    const user = userEvent.setup();
    await openSheet(user);
    await user.type(field('Text'), 'regardless{Enter}');

    await user.click(await screen.findByRole('button', { name: 'Undo' }));

    expect(vi.mocked(removeItem)).toHaveBeenCalledWith(expect.anything(), 'item-1');
  });

  it('keeps everything on a failed save and says so in the sheet', async () => {
    vi.mocked(captureItem).mockRejectedValueOnce(new Error('unavailable'));
    setup();
    const user = userEvent.setup();
    await openSheet(user);

    await user.type(field('Text'), 'regardless{Enter}');

    expect((await within(dialog()).findByRole('alert')).textContent).toBe(
      'Could not save. Try again.',
    );
    expect((field('Text') as HTMLInputElement).value).toBe('regardless');

    await user.click(saveButton());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(vi.mocked(captureItem)).toHaveBeenCalledTimes(2);
  });

  it('saves once when Save is pressed again while saving', async () => {
    let finish = (_id: string) => {};
    vi.mocked(captureItem).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    setup();
    const user = userEvent.setup();
    await openSheet(user);

    await user.type(field('Text'), 'regardless{Enter}');
    // The busy button ignores presses; the form can still be submitted from the keyboard.
    await user.type(field('Text'), '{Enter}');
    finish('item-1');

    await screen.findByText('Saved. The AI is drafting the card.');
    expect(vi.mocked(captureItem)).toHaveBeenCalledTimes(1);
  });

  it('keeps what was typed when the sheet is closed without saving', async () => {
    setup();
    const user = userEvent.setup();
    await openSheet(user);
    await user.type(field('Text'), 'put off');

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener());

    await openSheet(user);
    expect((field('Text') as HTMLInputElement).value).toBe('put off');
    expect(vi.mocked(captureItem)).not.toHaveBeenCalled();
  });

  it('says why saving waits while offline', async () => {
    const { setOnline } = setup();
    const user = userEvent.setup();
    await openSheet(user);
    await user.type(field('Text'), 'regardless');

    setOnline(false);
    flush();

    expect(within(dialog()).getByText('No connection. Saving needs the internet.')).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    await user.type(field('Text'), '{Enter}');
    expect(vi.mocked(captureItem)).not.toHaveBeenCalled();
  });
});

describe('CaptureSheet: Paste many', () => {
  /** The one live region that says what the last save did. */
  const notice = () => within(dialog()).getByRole('status');
  const paste = async (user: ReturnType<typeof userEvent.setup>, text: string) => {
    await openSheet(user);
    await user.click(within(dialog()).getByRole('button', { name: 'Paste many' }));
    await waitFor(() => expect(document.activeElement).toBe(field('Items')));
    await user.click(field('Items'));
    await user.paste(text);
  };

  it('counts the items as they are typed and saves them', async () => {
    vi.mocked(captureMany).mockResolvedValue(['a', 'b', 'c']);
    const { store } = setup();
    const user = userEvent.setup();

    await paste(user, '1. put off\n2. regardless\n\n- take for granted\n- Put off');

    expect(screen.getByRole('dialog', { name: 'Paste many' })).toBeTruthy();
    expect(within(dialog()).getByText('3 items')).toBeTruthy();
    await user.click(saveButton('Save 3 items'));

    expect(vi.mocked(captureMany)).toHaveBeenCalledWith(
      store,
      ['put off', 'regardless', 'take for granted'],
      NOW,
    );
    expect(await screen.findByText('Saved 3 items. The AI is drafting the cards.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('saves at most 200 items at once and keeps the rest for the next save', async () => {
    vi.mocked(captureMany).mockImplementation(async (_store, texts) => texts.map(String));
    setup();
    const user = userEvent.setup();
    const words = Array.from({ length: 203 }, (_, i) => `word ${i}`);

    await paste(user, words.join('\n'));

    expect(
      within(dialog()).getByText(
        '200 items, the most at once. The rest stay here for the next save.',
      ),
    ).toBeTruthy();
    await user.click(saveButton('Save 200 items'));

    expect(vi.mocked(captureMany)).toHaveBeenLastCalledWith(
      expect.anything(),
      words.slice(0, 200),
      NOW,
    );
    await waitFor(() =>
      expect(notice().textContent).toBe('Saved 200 items. Save again for the rest.'),
    );
    expect((field('Items') as HTMLTextAreaElement).value).toBe(words.slice(200).join('\n'));
    expect(within(dialog()).getByText('3 items')).toBeTruthy();
  });

  it('after a partial failure, keeps only the lines that were not saved', async () => {
    const lines = Array.from({ length: 45 }, (_, i) => `question ${i}`);
    vi.mocked(captureMany).mockRejectedValueOnce(
      new PartialSaveError(30, 45, { cause: new Error('unavailable') }),
    );
    setup();
    const user = userEvent.setup();

    await paste(user, lines.join('\n'));
    await user.click(saveButton('Save 45 items'));

    await waitFor(() =>
      expect(notice().textContent).toBe('Saved 30 of 45. Try again to save the rest.'),
    );
    expect((field('Items') as HTMLTextAreaElement).value).toBe(lines.slice(30).join('\n'));

    vi.mocked(captureMany).mockResolvedValueOnce(lines.slice(30));
    await user.click(saveButton('Save 15 items'));
    expect(vi.mocked(captureMany)).toHaveBeenLastCalledWith(
      expect.anything(),
      lines.slice(30),
      NOW,
    );
    expect(await screen.findByText('Saved 15 items. The AI is drafting the cards.')).toBeTruthy();
  });

  it('keeps every line when nothing was saved', async () => {
    vi.mocked(captureMany).mockRejectedValueOnce(new Error('permission-denied'));
    setup();
    const user = userEvent.setup();

    await paste(user, 'put off\nregardless');
    await user.click(saveButton('Save 2 items'));

    await waitFor(() => expect(notice().textContent).toBe('Could not save. Try again.'));
    expect((field('Items') as HTMLTextAreaElement).value).toBe('put off\nregardless');
  });

  it('closed during the save, says what the save did in a toast, and opens on what is left', async () => {
    const lines = Array.from({ length: 45 }, (_, i) => `question ${i}`);
    let fail = (_error: Error) => {};
    vi.mocked(captureMany).mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );
    setup();
    const user = userEvent.setup();
    await paste(user, lines.join('\n'));
    await user.click(saveButton('Save 45 items'));

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fail(new PartialSaveError(30, 45, { cause: new Error('unavailable') }));

    expect(await screen.findByText('Saved 30 of 45. Try again to save the rest.')).toBeTruthy();
    await user.click(opener());
    await screen.findByRole('dialog', { name: 'Paste many' });
    expect((field('Items') as HTMLTextAreaElement).value).toBe(lines.slice(30).join('\n'));
    expect(notice().textContent).toBe('');
  });

  it('goes back to one item, with focus in its field', async () => {
    setup();
    const user = userEvent.setup();
    await paste(user, 'put off');

    await user.click(within(dialog()).getByRole('button', { name: 'Add one item' }));

    expect(screen.getByRole('dialog', { name: 'Capture' })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(field('Text')));
  });
});
