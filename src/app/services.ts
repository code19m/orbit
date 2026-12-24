import { type Accessor, createMemo, createSignal } from 'solid-js';
import type { AiClient } from '~/ai/client';
import { type Account, signOut } from '~/data/auth';
import { dueCardsStream, newCardsStream } from '~/data/cards';
import { createCopies, listOf, type Seen } from '~/data/copies';
import type { Services } from '~/data/firebase';
import { itemsStream } from '~/data/items';
import { live, type Source } from '~/data/live';
import { recentReviews } from '~/data/reviews';
import { parseCard, parseItem, parseTopic } from '~/data/schemas';
import { settingsStream } from '~/data/settings';
import type { UserStore } from '~/data/store';
import { topicsStream } from '~/data/topics';
import { createEstimator } from '~/domain/estimate';
import { createSchedulers } from '~/domain/scheduler';
import { parseSettings } from '~/domain/settings';
import type { AppServices } from '~/features/context';
import type { DevicePrefs } from '~/platform';
import { createClock, endOfDay } from './clock';

export interface ServicesInput {
  firebase: Services;
  uid: string;
  account: Accessor<Account>;
  online: Accessor<boolean>;
  prefs: DevicePrefs;
  ai: AiClient;
  showTheme: AppServices['showTheme'];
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
  const [reviewed, setReviewed] = createSignal(0);

  // Each shared list shows this device's copy until the server's arrives (ADR 0018).
  const copies = createCopies(input.firebase.device, input.uid, now);
  const seen: Accessor<Seen<unknown>>[] = [];
  const shared = <T>(source: () => Source<Seen<T>>): Accessor<T> => {
    const list = live(source);
    seen.push(list);
    return createMemo(() => list().value);
  };

  return {
    account: input.account,
    store,
    now,
    clock,
    online: input.online,
    prefs: input.prefs,
    ai: input.ai,
    settings: shared(() => copies.follow('settings', parseSettings, settingsStream(store))),
    showTheme: input.showTheme,
    topics: shared(() => copies.follow('topics', listOf(parseTopic), topicsStream(store))),
    inbox: shared(() => copies.follow('inbox', listOf(parseItem), itemsStream(store, 'inbox'))),
    practice: {
      due: shared(() => {
        const until = new Date(horizon());
        return copies.follow('due', listOf(parseCard), dueCardsStream(store, until), until);
      }),
      fresh: shared(() => copies.follow('fresh', listOf(parseCard), newCardsStream(store))),
      estimate: createMemo(async () => {
        reviewed();
        return createEstimator(await recentReviews(store));
      }),
      refreshEstimate: () => setReviewed((count) => count + 1),
      schedulers: createMemo(async () => {
        const schedulers = createSchedulers();
        await schedulers.ready();
        return schedulers;
      }),
    },
    synced: createMemo(() => seen.every((list) => list().live) || NEVER),
    signOut: () => signOut(input.firebase),
  };
}

/** Keeps what reads it waiting until it is worked out again. */
const NEVER = new Promise<never>(() => {});
