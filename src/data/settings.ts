import { onSnapshot, setDoc } from 'firebase/firestore';
import { parseSettings, type Settings } from '~/domain/settings';
import type { Source } from './live';
import { type UserStore, userRef } from './store';

/** The learner's settings; defaults until they change one (architecture.md §3). */
export function settingsStream(store: UserStore): Source<Settings> {
  return (next, error) =>
    onSnapshot(userRef(store), (snapshot) => next(parseSettings(snapshot.data()?.settings)), error);
}

/** A change to some settings. Nested groups may be partial: `{ session: { minutes: 20 } }`. */
export type SettingsChange = {
  [K in keyof Settings]?: Settings[K] extends unknown[]
    ? Settings[K]
    : Settings[K] extends object
      ? Partial<Settings[K]>
      : Settings[K];
};

/** Saves changed settings; fields not named keep their value. Lists are replaced whole. */
export function updateSettings(store: UserStore, change: SettingsChange, now: Date): Promise<void> {
  return setDoc(userRef(store), { settings: change, updatedAt: now }, { merge: true });
}
