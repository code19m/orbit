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

const isGroup = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The change without undefined values and empty groups. A merged write stores a group as
 * given, so an empty group would replace the stored one with an empty map.
 */
function compact(change: SettingsChange): Record<string, unknown> {
  const compacted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(change)) {
    if (value === undefined) continue;
    if (!isGroup(value)) {
      compacted[key] = value;
      continue;
    }
    const fields = Object.entries(value).filter(([, field]) => field !== undefined);
    if (fields.length > 0) compacted[key] = Object.fromEntries(fields);
  }
  return compacted;
}

/**
 * Saves changed settings; fields not named keep their value. Lists are replaced whole. An
 * empty change writes nothing.
 */
export async function updateSettings(
  store: UserStore,
  change: SettingsChange,
  now: Date,
): Promise<void> {
  const settings = compact(change);
  if (Object.keys(settings).length === 0) return;
  await setDoc(userRef(store), { settings, updatedAt: now }, { merge: true });
}
