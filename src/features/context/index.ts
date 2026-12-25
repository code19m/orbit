import { type Accessor, createContext, useContext } from 'solid-js';
import type { AiClient } from '~/ai/client';
import type { Action } from '~/data/actions';
import type { Account } from '~/data/auth';
import type { Copies } from '~/data/copies';
import type { PracticeItems } from '~/data/practice-items';
import type { Card, Item, Topic } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import type { Schedulers } from '~/domain/scheduler';
import type { Settings } from '~/domain/settings';
import type { DevicePrefs, VoiceInput } from '~/platform';

/**
 * What every screen of the signed-in app shares. `app/` creates it once per signed-in account
 * and provides it with {@link AppContext}; features read it with {@link useApp}.
 *
 * The lists are Firestore listeners that stay open for the whole visit, so moving between
 * screens reads nothing again (architecture.md §3, reads). A list starts with what this device
 * saw last; without that, reading it before its first snapshot suspends the nearest `<Loading>`.
 */
export interface AppServices {
  /** The signed-in Google account; its name and photo can change. */
  account: Accessor<Account>;
  store: UserStore;
  /** What this device last saw of the learner's data (ADR 0020). */
  copies: Copies;
  /** The device clock. */
  now: () => Date;
  /** The time, updated every minute, for what changes as time passes (due cards). */
  clock: Accessor<Date>;
  /** False while the server cannot be reached: some changes, and the AI, then wait (ADR 0020). */
  online: Accessor<boolean>;
  prefs: DevicePrefs;
  /** Gemini, or the deterministic fake in tests (`VITE_AI=fake`). */
  ai: AiClient;
  /** Speaking instead of typing, on this device (ADR 0021). */
  voice: VoiceInput;
  settings: Accessor<Settings>;
  /**
   * Shows a theme before the stored settings have it, such as the one Settings is still
   * saving; `undefined` shows the stored theme again. The app applies one theme at a time.
   */
  showTheme: (theme: Settings['theme'] | undefined) => void;
  /**
   * Saves what the learner did in the background, also without a connection (ADR 0020): the
   * lists below show it at once, so the screen moves on without waiting. Resolves to false when
   * the server refused it, which a toast has explained by then. `at` is now unless given.
   */
  save: (action: Action, at?: Date) => Promise<boolean>;
  /**
   * Whether this device can keep what waits to be saved. Where storage is blocked or full it is
   * only in this tab, and lost with it.
   */
  keeps: () => boolean;
  /** The learner's list of topics: English first, then the others by name. */
  topics: Accessor<Topic[]>;
  /** Inbox items, oldest first. */
  inbox: Accessor<Item[]>;
  practice: PracticeData;
  /**
   * Whether every list above has come from the server in this visit. Until then a list can be
   * this device's copy from an earlier one (ADR 0020): fine to show, but it may be old. So this
   * comes first where that matters: to change what a list holds, or to say what is not on it.
   */
  synced: Accessor<boolean>;
  /** Suspends until the lists are {@link synced}, for what waits for that anyway. */
  whenSynced: Accessor<true>;
  /**
   * Signs out, which removes what this device keeps. Rejects with {@link UnsavedError} when the
   * learner's last changes cannot be saved first, unless they choose to lose them: `anyway`.
   */
  signOut: (anyway?: boolean) => Promise<void>;
}

/** Signing out would lose changes that the server does not have yet. */
export class UnsavedError extends Error {
  constructor(readonly count: number) {
    super(`Changes not saved yet: ${count}`);
    this.name = 'UnsavedError';
  }
}

/** What practice chooses its cards from (learning-model.md §7). */
export interface PracticeData {
  /** Practised cards due by the end of tomorrow, soonest first: some are not due yet. */
  due: Accessor<Card[]>;
  /** The first page of new cards, in approval order. */
  fresh: Accessor<Card[]>;
  /** The content of the cards. */
  items: Omit<PracticeItems, 'stop'>;
  /** Ready to answer retrievability; schedulers for each memory target. */
  schedulers: Accessor<Schedulers>;
}

export const AppContext = createContext<AppServices>();

/** The signed-in app's shared services. Throws outside the signed-in app. */
export function useApp(): AppServices {
  return useContext(AppContext);
}
