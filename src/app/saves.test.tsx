import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { type Action, type ActionOf, sendAction } from '~/data/actions';
import type { Seen } from '~/data/copies';
import { RefusedError } from '~/data/errors';
import { DraftChangedError, NotInInboxError } from '~/data/items';
import type { Source } from '~/data/live';
import { ReviewedElsewhereError } from '~/data/reviews';
import type { Card, Item } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import { NEW_DRAFT } from '~/domain/draft';
import { Rating } from '~/domain/model';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import { card, minutes, NOW } from '~/test/cards';
import { VOCAB } from '~/test/content';
import { memoryDevice } from '~/test/device';
import { item } from '~/test/items';
import { renderTest } from '~/test/render';
import { clearToasts, ToastRegion } from '~/ui';
import { createSaves, type Saves } from './saves';

vi.mock('~/data/actions', async (original) => ({
  ...(await original<typeof import('~/data/actions')>()),
  sendAction: vi.fn(),
}));

const refusal = () => new RefusedError('Bad data.');

const { retention } = DEFAULT_SETTINGS;
const inboxItem = (id: string, minute = 0): Item =>
  item(
    id,
    { kind: 'vocab', content: VOCAB },
    { status: 'inbox', draft: NEW_DRAFT, createdAt: minutes(minute) },
  );
const approve = (itemId: string, change: Partial<ActionOf<'approve'>> = {}): Action => ({
  kind: 'approve',
  itemId,
  title: itemId,
  approval: {
    approved: { kind: 'vocab', content: VOCAB },
    level: 'master',
    topicIds: [],
    revision: 0,
  },
  retention,
  related: [],
  siblingKey: itemId,
  ...change,
});
const discard = (itemId: string): Action => ({ kind: 'discard', itemId, title: itemId });
const capture = (itemId: string): Action => ({
  kind: 'capture',
  itemId,
  capture: { text: itemId, source: 'text' },
});
/** A grade that makes the card due in an hour. */
const grade = (graded: Card, title = graded.id): Action => ({
  kind: 'grade',
  title,
  review: {
    reviewId: 'r1',
    card: graded,
    rating: Rating.Remembered,
    exercise: 'recognize',
    elapsedMs: 0,
    sessionId: 's1',
    device: 'mobile',
  },
  retention: 0.9,
  schedule: { ...graded.fsrs, state: 2, reps: graded.fsrs.reps + 1, dueAt: minutes(60) },
});

interface Start {
  inbox?: Item[];
  due?: Card[];
  fresh?: Card[];
  /** The lists are this device's copies: the server has not answered yet. */
  copies?: boolean;
  online?: boolean;
  values?: Map<string, unknown>;
}

function setup(start: Start = {}) {
  const [online, setOnline] = createSignal(start.online ?? true);
  const openInbox = vi.fn();
  let saves: Saves | undefined;
  const { unmount } = renderTest(() => {
    saves = createSaves({
      store: { uid: 'u1' } as UserStore,
      device: memoryDevice(start.values),
      now: () => NOW,
      online,
      schedulers: () => new Promise(() => {}),
      validToken: async () => {},
      openInbox,
    });
    return <ToastRegion />;
  });
  flush();
  const created = saves as Saves;

  /** A list the server follows, and what the screens see of it. */
  const follow = <T,>(
    change: (source: Source<Seen<T[]>>) => Source<Seen<T[]>>,
    first: T[] = [],
  ) => {
    let send = (_seen: Seen<T[]>) => {};
    let shown: Seen<T[]> | undefined;
    const source: Source<Seen<T[]>> = (next) => {
      send = next;
      next({ value: first, live: start.copies !== true });
      return () => {};
    };
    const stop = change(source)((seen) => {
      shown = seen;
    }, vi.fn());
    return {
      stop,
      shown: () => shown as Seen<T[]>,
      send: (value: T[]) => send({ value, live: true }),
    };
  };
  const inbox = follow(created.inbox, start.inbox);
  const due = follow(created.due, start.due);
  const fresh = follow(created.fresh, start.fresh);
  const dates = (cards: Card[]) => cards.map((entry) => [entry.id, entry.fsrs.dueAt]);
  return {
    ...created,
    openInbox,
    unmount,
    setOnline,
    /** The lists as the screens see them. */
    inbox: () => inbox.shown().value.map((entry) => entry.id),
    items: () => inbox.shown().value,
    isLive: () => inbox.shown().live,
    due: () => dates(due.shown().value),
    fresh: () => dates(fresh.shown().value),
    /** The server's lists, as the listeners bring them. */
    lists: { inbox: inbox.send, due: due.send, fresh: fresh.send },
  };
}

/** Sends the test answers itself, one for each action, in the order they are sent. */
function answers() {
  type Answer = { resolve: (left: string[]) => void; reject: (error: unknown) => void };
  const waiting: Answer[] = [];
  vi.mocked(sendAction).mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        waiting.push({ resolve, reject });
      }),
  );
  const settle = async (act: (answer: (typeof waiting)[number]) => void) => {
    await vi.waitFor(() => expect(waiting).not.toHaveLength(0));
    act(waiting.shift() as (typeof waiting)[number]);
    await new Promise((done) => setTimeout(done));
  };
  return {
    /** `left` are the added items that another device has handled since. */
    accept: (left: string[] = []) => settle((answer) => answer.resolve(left)),
    refuse: (error: unknown) => settle((answer) => answer.reject(error)),
  };
}

const sent = () => vi.mocked(sendAction).mock.calls.map(([, entry]) => entry.action);
const findToast = (message: string) => screen.findByText(message);

beforeEach(() => {
  vi.mocked(sendAction).mockReset().mockResolvedValue([]);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  clearToasts();
  vi.restoreAllMocks();
});

describe('the Inbox while changes are saved', () => {
  it('leaves out an approved or discarded item at once, until the server’s list does', async () => {
    const answer = answers();
    const saves = setup({ inbox: [inboxItem('a'), inboxItem('b'), inboxItem('c')] });
    void saves.save(approve('a'));
    void saves.save(discard('b'));
    expect(saves.inbox()).toEqual(['c']);

    // The answers come before the list that follows from them.
    await answer.accept();
    await answer.accept();
    expect(saves.inbox()).toEqual(['c']);
    saves.lists.inbox([inboxItem('b'), inboxItem('c')]);
    expect(saves.inbox()).toEqual(['c']);
    saves.lists.inbox([inboxItem('c')]);
    expect(saves.inbox()).toEqual(['c']);

    // From here on the server's list is what counts: another device restored the item.
    saves.lists.inbox([inboxItem('b'), inboxItem('c')]);
    expect(saves.inbox()).toEqual(['b', 'c']);
  });

  it('keeps an approved item out while the list is this device’s old copy', async () => {
    const saves = setup({ inbox: [inboxItem('a')], copies: true });
    expect(await saves.save(approve('a'))).toBe(true);
    expect(saves.inbox()).toEqual([]);
    expect(saves.isLive()).toBe(false);
    saves.lists.inbox([]);
    expect(saves.inbox()).toEqual([]);
    expect(saves.isLive()).toBe(true);
  });

  it('shows a capture at once, oldest first, and as one row all the time', async () => {
    const answer = answers();
    const saves = setup({ inbox: [inboxItem('old', -5), inboxItem('later', 5)], copies: true });
    void saves.save(capture('new'));
    expect(saves.inbox()).toEqual(['old', 'new', 'later']);
    const row = saves.items()[1];
    expect(row).toMatchObject({ text: 'new', status: 'inbox', createdAt: NOW, siblingKey: 'new' });

    // Saved, but the list is still the old copy; other changes do not draw the row again.
    await answer.accept();
    void saves.save(discard('later'));
    expect(saves.items()[1]).toBe(row);

    const listed = inboxItem('new');
    saves.lists.inbox([listed]);
    expect(saves.items()).toEqual([listed]);
    saves.lists.inbox([]);
    expect(saves.inbox()).toEqual([]);
  });

  it('does not bring back a capture that an earlier try saved and another device handled', async () => {
    const answer = answers();
    const saves = setup({ inbox: [inboxItem('a')] });
    void saves.save(capture('new'));
    expect(saves.inbox()).toEqual(['a', 'new']);
    await answer.accept(['new']);
    expect(saves.inbox()).toEqual(['a']);

    const related = [
      { id: 'w1', term: 'meticulously' },
      { id: 'w2', term: 'meticulousness' },
    ];
    void saves.save({ kind: 'related', parent: { id: 'a', siblingKey: 'a' }, related });
    await answer.accept(['w1']);
    expect(saves.inbox()).toEqual(['a', 'w2']);
  });

  it('shows the related words at once, and sends them when the item is approved', async () => {
    const answer = answers();
    const related = [{ id: 'w1', term: 'meticulously' }];
    const saves = setup({ inbox: [inboxItem('a')] });
    void saves.save(approve('a', { related, siblingKey: 'group' }));
    const word = { id: 'w1', text: 'meticulously', parentId: 'a', siblingKey: 'group' };
    expect(saves.items()).toMatchObject([word]);

    await answer.accept();
    expect(sent().slice(1)).toEqual([
      { kind: 'related', parent: { id: 'a', siblingKey: 'group' }, related },
    ]);
    expect(saves.items()).toMatchObject([word]);
    await answer.refuse(refusal());
    expect(saves.items()).toEqual([]);
    expect(await findToast('Could not add the related words to your Inbox.')).toBeTruthy();
  });

  it('adds no related words when the approval is refused', async () => {
    const answer = answers();
    const saves = setup({ inbox: [inboxItem('a')] });
    void saves.save(approve('a', { related: [{ id: 'w1', term: 'meticulously' }] }));
    await answer.refuse(new DraftChangedError());
    expect(sent()).toHaveLength(1);
    expect(saves.inbox()).toEqual(['a']);
  });

  it('takes back a capture and a discard with Undo, before either is sent', async () => {
    answers();
    const saves = setup({ inbox: [inboxItem('a')], online: false });
    void saves.save(capture('new'));
    void saves.save({ kind: 'uncapture', itemId: 'new' });
    void saves.save(discard('a'));
    expect(saves.inbox()).toEqual([]);
    void saves.save({ kind: 'restore', itemId: 'a', retention });
    expect(saves.inbox()).toEqual(['a']);
  });
});

describe('the cards while grades are saved', () => {
  it('have their new schedule at once, until the server’s lists have it', async () => {
    const answer = answers();
    const [studied, fresh] = [card('a'), card('n', { fresh: true })];
    const saves = setup({ due: [studied], fresh: [fresh] });
    void saves.save(grade(studied));
    void saves.save(grade(fresh));
    const [after, afterNew] = [
      ['a', minutes(60)],
      ['n', minutes(60)],
    ];
    expect(saves.due()).toEqual([after, afterNew]);
    expect(saves.fresh()).toEqual([afterNew]);

    await answer.accept();
    await answer.accept();
    // An old list, brought by another change, does not take the grades back.
    saves.lists.due([studied, card('b')]);
    saves.lists.fresh([fresh, card('m', { fresh: true })]);
    expect(saves.due()).toEqual([after, ['b', minutes(-60)]]);
    expect(saves.fresh()).toEqual([afterNew, ['m', minutes(-60)]]);

    // From here on the server's lists are what counts: another device graded the card again.
    const stored = { ...studied, fsrs: { ...studied.fsrs, reps: 4, dueAt: minutes(90) } };
    saves.lists.due([stored]);
    saves.lists.fresh([]);
    expect(saves.due()).toEqual([['a', minutes(90)]]);
    expect(saves.fresh()).toEqual([]);
  });

  it('are due as before when the grade is refused', async () => {
    const answer = answers();
    const graded = card('a');
    const saves = setup({ due: [graded] });
    const result = saves.save(grade(graded, 'meticulous'));
    await answer.refuse(new ReviewedElsewhereError());
    expect(await result).toBe(false);
    expect(saves.due()).toEqual([['a', minutes(-60)]]);
    expect(await findToast('“meticulous” was practised on another device.')).toBeTruthy();
  });
});

describe('a change the server refuses', () => {
  it('names the item that another device handled first, and leaves it out', async () => {
    const saves = setup({ inbox: [inboxItem('a')] });
    vi.mocked(sendAction).mockRejectedValueOnce(new NotInInboxError());
    expect(await saves.save(approve('a', { title: 'a long title of an item in the Inbox' }))).toBe(
      false,
    );
    // The list that says so is still on its way.
    expect(saves.inbox()).toEqual([]);
    expect(
      await findToast('“a long title of an item in the Inbox” was handled on another device.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();
  });

  it('puts an item with a new draft back, and opens it', async () => {
    const saves = setup({ inbox: [inboxItem('a')] });
    vi.mocked(sendAction).mockRejectedValueOnce(new DraftChangedError());
    await saves.save(approve('a'));
    expect(saves.inbox()).toEqual(['a']);
    expect(await findToast('“a” changed on another device.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(saves.openInbox).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('says once why several were refused, as after practice on two devices offline', async () => {
    const saves = setup({
      inbox: ['a', 'b', 'c', 'd'].map((id) => inboxItem(id)),
      due: ['x', 'y'].map((id) => card(id)),
    });
    const refuse = async (error: Error, actions: Action[]) => {
      vi.mocked(sendAction).mockRejectedValue(error);
      await Promise.all(actions.map((action) => saves.save(action)));
    };
    // One of the two cards was graded twice.
    const grades = ['x', 'y', 'x'].map((id) => grade(card(id)));
    await refuse(new ReviewedElsewhereError(), grades);
    expect(await findToast('2 cards were practised on another device.')).toBeTruthy();
    await refuse(new NotInInboxError(), [approve('a'), discard('b')]);
    expect(await findToast('2 items were handled on another device.')).toBeTruthy();
    await refuse(new DraftChangedError(), [approve('c'), approve('d')]);
    expect(await findToast('2 items changed on another device.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Open Inbox' }));
    expect(saves.openInbox).toHaveBeenCalledExactlyOnceWith();
    expect(screen.queryByText(/“/)).toBeNull();
  });

  it('keeps the news for a learner who left the page just after it came', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    onTestFinished(() => void vi.useRealTimers());
    const saves = setup();
    vi.mocked(sendAction).mockRejectedValueOnce(refusal());
    await saves.save(capture('new'));
    await vi.advanceTimersByTimeAsync(500);
    expect(screen.queryByText('Could not save “new”.')).toBeTruthy();

    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(screen.queryByText('Could not save “new”.')).toBeTruthy();
  });

  it('offers to send several again together', async () => {
    const saves = setup({ inbox: [inboxItem('a')] });
    const actions = [discard('a'), capture('new')];
    vi.mocked(sendAction).mockRejectedValue(refusal());
    await Promise.all(actions.map((action) => saves.save(action)));
    expect(await findToast('Could not save 2 changes.')).toBeTruthy();
    vi.mocked(sendAction).mockResolvedValue([]);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => expect(sent()).toEqual([...actions, ...actions]));
    expect(saves.unsaved()).toBe(0);
  });

  it.each([
    ['an approval', approve('a'), 'Could not save “a”.'],
    ['a discard', discard('a'), 'Could not save “a”.'],
    ['a capture', capture('new'), 'Could not save “new”.'],
    [
      'the related words',
      { kind: 'related', parent: { id: 'a', siblingKey: 'a' }, related: [{ id: 'w', term: 'w' }] },
      'Could not add the related words to your Inbox.',
    ],
  ] as [string, Action, string][])('offers to send %s again', async (_, action, message) => {
    const saves = setup({ inbox: [inboxItem('a')] });
    const before = saves.inbox();
    vi.mocked(sendAction).mockRejectedValueOnce(refusal());
    expect(await saves.save(action)).toBe(false);
    expect(saves.inbox()).toEqual(before);
    expect(await findToast(message)).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await vi.waitFor(() => expect(sent()).toEqual([action, action]));
  });

  it.each([
    [
      'a capture',
      { kind: 'uncapture', itemId: 'a' },
      'Could not undo. You can discard the item in the Inbox.',
    ],
    [
      'a discard',
      { kind: 'restore', itemId: 'a', retention },
      'Could not undo. You can restore the item in the Library.',
    ],
    ['a grade', grade(card('a')), 'Could not save “a”.'],
  ] as [string, Action, string][])(
    'says what is left to do about %s',
    async (_, action, message) => {
      vi.mocked(sendAction).mockRejectedValueOnce(refusal());
      expect(await setup().save(action)).toBe(false);
      expect(await findToast(message)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    },
  );
});

describe('changes that wait', () => {
  it('show and are saved at the next visit', async () => {
    const values = new Map<string, unknown>();
    answers();
    const before = setup({ inbox: [inboxItem('a')], values });
    void before.save(discard('a'));
    void before.save(capture('new'));
    before.unmount();

    const answer = answers();
    const saves = setup({ inbox: [inboxItem('a')], copies: true, values });
    await vi.waitFor(() => expect(saves.inbox()).toEqual(['new']));
    expect(await saves.settled(0)).toBe(2);
    await answer.accept();
    await answer.accept();
    expect(await saves.settled(0)).toBe(0);
    expect(values.size).toBe(0);
  });

  it('are sent as soon as the connection is back', async () => {
    vi.mocked(sendAction).mockRejectedValueOnce(new Error('Offline.'));
    const saves = setup({ inbox: [inboxItem('a')], online: false });
    const result = saves.save(discard('a'));
    await new Promise((done) => setTimeout(done));
    expect(sent()).toHaveLength(1);
    saves.setOnline(true);
    flush();
    expect(await result).toBe(true);
    expect(sent()).toHaveLength(2);
  });
});
