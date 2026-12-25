import { type Accessor, createMemo, onCleanup, untrack } from 'solid-js';
import type { AiClient } from '~/ai/client';
import { type Account, signOut, validToken } from '~/data/auth';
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
import { createSchedulers, type Schedulers } from '~/domain/scheduler';
import { parseSettings } from '~/domain/settings';
import { type AppServices, UnsavedError } from '~/features/context';
import { type Connection, createVoiceInput, type DevicePrefs } from '~/platform';
import { createClock, endOfDay } from './clock';
import { createSaves, type Saves } from './saves';

export interface ServicesInput {
  firebase: Services;
  uid: string;
  account: Accessor<Account>;
  connection: Connection;
  prefs: DevicePrefs;
  ai: AiClient;
  showTheme: AppServices['showTheme'];
  /** Opens the Inbox, or one of its items. */
  openInbox: (itemId?: string) => void;
}

export interface SignedInServices extends AppServices {
  /** The learner's changes on their way to the server. */
  saves: Pick<Saves, 'unsaved' | 'failing' | 'sent'>;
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

  const { device } = input.firebase;
  const copies = createCopies(device, input.uid, now);
  const loadSchedulers = schedulersLoader();
  const saves = createSaves({
    store,
    device,
    now,
    online,
    schedulers: loadSchedulers,
    validToken: () => validToken(input.firebase),
    openInbox: input.openInbox,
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
  const items = createPracticeItems(store, device);
  onCleanup(items.stop);
  const schedulers = createMemo(() => loadSchedulers());

  const synced = createMemo(() => seen.every((list) => list().live));
  const settingsNow = valueOnly(settings);

  return {
    account: input.account,
    store,
    copies,
    now,
    clock,
    online,
    prefs: input.prefs,
    ai: input.ai,
    voice: createVoiceInput(() => settingsNow().translationLanguages),
    settings: settingsNow,
    showTheme: input.showTheme,
    save: saves.save,
    keeps: device.works,
    saves,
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
      // The rest is removed when the session ends (Gate.tsx), however it ends. Changes that are
      // not saved stay then, unless the learner gave them up here.
      if (anyway) await saves.drop();
    },
  };
}

/** Loads the schedulers once. A load that failed is tried again by the next call. */
function schedulersLoader(): () => Promise<Schedulers> {
  let loading: Promise<Schedulers> | undefined;
  const load = async () => {
    try {
      const created = createSchedulers();
      await created.ready();
      return created;
    } catch (error) {
      loading = undefined;
      throw error;
    }
  };
  return () => {
    loading ??= load();
    return loading;
  };
}

/** The value alone, which stays the same when only its origin changes. */
const valueOnly = <T>(list: Accessor<Seen<T>>): Accessor<T> => createMemo(() => list().value);

/** How long signing out waits for the last changes to be saved. */
const SIGN_OUT_WAIT_MS = 10_000;

/** Keeps what reads it waiting until it is worked out again. */
const NEVER = new Promise<never>(() => {});
