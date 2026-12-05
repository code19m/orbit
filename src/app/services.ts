import { type Accessor, createMemo, createSignal } from 'solid-js';
import type { AiClient } from '~/ai/client';
import { type Account, signOut } from '~/data/auth';
import { dueCardsStream, newCardsStream } from '~/data/cards';
import type { Services } from '~/data/firebase';
import { itemsStream } from '~/data/items';
import { live } from '~/data/live';
import { recentReviews } from '~/data/reviews';
import { settingsStream } from '~/data/settings';
import type { UserStore } from '~/data/store';
import { topicsStream } from '~/data/topics';
import { createEstimator } from '~/domain/estimate';
import { createSchedulers } from '~/domain/scheduler';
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

  // The due-card listener's horizon is fixed when it starts, so it starts again each day.
  const horizon = createMemo(() => endOfDay(clock()).getTime());
  const [reviewed, setReviewed] = createSignal(0);

  return {
    account: input.account,
    store,
    now,
    clock,
    online: input.online,
    prefs: input.prefs,
    ai: input.ai,
    settings: live(() => settingsStream(store)),
    showTheme: input.showTheme,
    topics: live(() => topicsStream(store)),
    inbox: live(() => itemsStream(store, 'inbox')),
    practice: {
      due: live(() => dueCardsStream(store, new Date(horizon()))),
      fresh: live(() => newCardsStream(store)),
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
    signOut: () => signOut(input.firebase),
  };
}
