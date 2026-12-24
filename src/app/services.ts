import { type Accessor, createMemo, resolve, untrack } from 'solid-js';
import type { AiClient } from '~/ai/client';
import { type Account, signOut } from '~/data/auth';
import { dueCardsStream, newCardsStream } from '~/data/cards';
import { createCopies, listOf, type Seen } from '~/data/copies';
import type { Services } from '~/data/firebase';
import { itemsStream } from '~/data/items';
import { live, type Source } from '~/data/live';
import { parseCard, parseItem, parseTopic } from '~/data/schemas';
import { settingsStream } from '~/data/settings';
import type { UserStore } from '~/data/store';
import { topicsStream } from '~/data/topics';
import { createSchedulers } from '~/domain/scheduler';
import { parseSettings } from '~/domain/settings';
import { type AppServices, UnsavedError } from '~/features/context';
import type { DevicePrefs } from '~/platform';
import { createClock, endOfDay } from './clock';
import { createSaves } from './saves';

export interface ServicesInput {
  firebase: Services;
  uid: string;
  account: Accessor<Account>;
  online: Accessor<boolean>;
  prefs: DevicePrefs;
  ai: AiClient;
  showTheme: AppServices['showTheme'];
  /** Opens an item of the Inbox. */
  openItem: (itemId: string) => void;
}

/**
 * The signed-in app's shared state (features/context). Its listeners stay open while the
 * account is signed in, so moving between screens reads nothing again.
 */
export function createAppServices(input: ServicesInput): AppServices {
  const store: UserStore = { db: input.firebase.db, uid: input.uid };
  const now = () => new Date();
  const clock = createClock(now);

  // The due-card listener's horizon is fixed when it starts, so it starts again each day. It
  // reaches to the end of tomorrow: the copy a day later still holds every card due by then.
  const horizon = createMemo(() => endOfDay(clock(), 1).getTime());

  // Each shared list shows this device's copy until the server's arrives (ADR 0018).
  const copies = createCopies(input.firebase.device, input.uid, now);
  const seen: Accessor<Seen<unknown>>[] = [];
  const shared = <T>(source: () => Source<Seen<T>>): Accessor<Seen<T>> => {
    const list = live(source);
    seen.push(list);
    return list;
  };
  const settings = shared(() => copies.follow('settings', parseSettings, settingsStream(store)));
  const topics = shared(() => copies.follow('topics', listOf(parseTopic), topicsStream(store)));
  const inbox = shared(() =>
    copies.follow('inbox', listOf(parseItem), itemsStream(store, 'inbox')),
  );
  const due = shared(() => {
    const until = new Date(horizon());
    return copies.follow('due', listOf(parseCard), dueCardsStream(store, until), until);
  });
  const fresh = shared(() => copies.follow('fresh', listOf(parseCard), newCardsStream(store)));
  const schedulers = createMemo(async () => {
    const created = createSchedulers();
    await created.ready();
    return created;
  });

  // From the server: a topic missing from an old copy would be made a second time.
  const liveTopics = createMemo(() => (topics().live ? topics().value : NEVER));
  const saves = createSaves({
    store,
    device: input.firebase.device,
    now,
    online: input.online,
    context: { topics: () => resolve(liveTopics), schedulers: () => resolve(schedulers) },
    lists: { inbox, due, fresh },
    openItem: input.openItem,
  });

  return {
    account: input.account,
    store,
    copies,
    now,
    clock,
    online: input.online,
    prefs: input.prefs,
    ai: input.ai,
    settings: createMemo(() => settings().value),
    showTheme: input.showTheme,
    save: saves.save,
    topics: createMemo(() => topics().value),
    inbox: saves.inbox,
    practice: { due: saves.due, fresh: saves.fresh, schedulers },
    synced: createMemo(() => seen.every((list) => list().live) || NEVER),
    async signOut() {
      // Signing out removes what this device keeps, so what waits is saved first.
      const saved = await saves.settled(untrack(input.online) ? SIGN_OUT_WAIT_MS : 0);
      if (!saved) throw new UnsavedError();
      await signOut(input.firebase);
    },
  };
}

/** How long signing out waits for the last changes to be saved. */
const SIGN_OUT_WAIT_MS = 10_000;

/** Keeps what reads it waiting until it is worked out again. */
const NEVER = new Promise<never>(() => {});
