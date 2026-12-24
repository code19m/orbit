import { type Accessor, createMemo, onCleanup, resolve, untrack } from 'solid-js';
import type { AiClient } from '~/ai/client';
import { type Account, signOut } from '~/data/auth';
import { dueCardsStream, newCardsStream } from '~/data/cards';
import { firestoreServer } from '~/data/connection';
import { createCopies, listOf, type Seen } from '~/data/copies';
import type { Services } from '~/data/firebase';
import { inboxStream } from '~/data/items';
import { live, type Source } from '~/data/live';
import { createPracticeItems } from '~/data/practice-items';
import { parseCard, parseItem } from '~/data/schemas';
import { settingsStream } from '~/data/settings';
import type { UserStore } from '~/data/store';
import { parseTopicList, topicsStream } from '~/data/topics';
import { createSchedulers } from '~/domain/scheduler';
import { parseSettings } from '~/domain/settings';
import { type AppServices, UnsavedError } from '~/features/context';
import type { Connection, DevicePrefs } from '~/platform';
import { createClock, endOfDay } from './clock';
import { createSaves } from './saves';

export interface ServicesInput {
  firebase: Services;
  uid: string;
  account: Accessor<Account>;
  connection: Connection;
  prefs: DevicePrefs;
  ai: AiClient;
  showTheme: AppServices['showTheme'];
  /** Opens an item of the Inbox. */
  openItem: (itemId: string) => void;
}

export interface SignedInServices extends AppServices {
  /** How many of the learner's changes the server does not have yet. */
  unsaved: Accessor<number>;
}

/**
 * The signed-in app's shared state (features/context). Its listeners stay open while the
 * account is signed in, so moving between screens reads nothing again.
 */
export function createAppServices(input: ServicesInput): SignedInServices {
  const store: UserStore = { db: input.firebase.db, uid: input.uid };
  const { online } = input.connection;
  onCleanup(input.connection.follow(firestoreServer(store)));
  const now = () => new Date();
  const clock = createClock(now);

  // The due-card listener's horizon is fixed when it starts, so it starts again each day. It
  // reaches to the end of tomorrow: the copy a day later still holds every card due by then.
  const horizon = createMemo(() => endOfDay(clock(), 1).getTime());

  const copies = createCopies(input.firebase.device, input.uid, now);
  const saves = createSaves({
    store,
    device: input.firebase.device,
    now,
    online,
    schedulers: () => resolve(schedulers),
    openItem: input.openItem,
  });

  // Each shared list shows this device's copy until the server's arrives, and what the learner
  // did since before the server has it (ADR 0020).
  const seen: Accessor<Seen<unknown>>[] = [];
  const shared = <T>(source: () => Source<Seen<T>>): Accessor<Seen<T>> => {
    const list = live(source);
    seen.push(list);
    return list;
  };
  const settings = shared(() => copies.follow('settings', parseSettings, settingsStream(store)));
  const topics = shared(() => copies.follow('topics', parseTopicList, topicsStream(store)));
  const inbox = shared(() =>
    saves.inbox(copies.follow('inbox', listOf(parseItem), inboxStream(store))),
  );
  const due = shared(() => {
    const until = new Date(horizon());
    const cards = dueCardsStream(store, until);
    return saves.due(copies.follow('due', listOf(parseCard), cards, until));
  });
  const fresh = shared(() =>
    saves.fresh(copies.follow('fresh', listOf(parseCard), newCardsStream(store))),
  );
  const items = createPracticeItems(store, input.firebase.device);
  onCleanup(items.stop);
  const schedulers = createMemo(async () => {
    const created = createSchedulers();
    await created.ready();
    return created;
  });

  const synced = createMemo(() => seen.every((list) => list().live));

  return {
    account: input.account,
    store,
    copies,
    now,
    clock,
    online,
    prefs: input.prefs,
    ai: input.ai,
    settings: valueOnly(settings),
    showTheme: input.showTheme,
    save: saves.save,
    unsaved: saves.unsaved,
    topics: valueOnly(topics),
    inbox: valueOnly(inbox),
    practice: { due: valueOnly(due), fresh: valueOnly(fresh), items, schedulers },
    synced,
    whenSynced: createMemo(() => synced() || NEVER),
    async signOut(anyway = false) {
      // Signing out removes what this device keeps, so what waits is saved first.
      if (!anyway) {
        const unsaved = await saves.settled(untrack(online) ? SIGN_OUT_WAIT_MS : 0);
        if (unsaved > 0) throw new UnsavedError(unsaved);
      }
      await signOut(input.firebase);
    },
  };
}

/** The value alone, which stays the same when only its origin changes. */
const valueOnly = <T>(list: Accessor<Seen<T>>): Accessor<T> => createMemo(() => list().value);

/** How long signing out waits for the last changes to be saved. */
const SIGN_OUT_WAIT_MS = 10_000;

/** Keeps what reads it waiting until it is worked out again. */
const NEVER = new Promise<never>(() => {});
