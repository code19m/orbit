import { onSnapshot, setDoc } from 'firebase/firestore';
import { parseSettings, type Settings } from '~/domain/settings';
import { lasting, type Source } from './live';
import { type UserStore, userRef } from './store';

/**
 * The learner's settings; defaults until they change one (architecture.md §3).
 *
 * The first value waits for the server, as list listeners do (`snapshotStream` in live.ts).
 * Started without a connection, Firestore first reports its local cache, which does not hold
 * the settings yet: they would read as the defaults, and a change made from them, such as a
 * language list, would replace the learner's own. After that, a snapshot is passed on only
 * when the settings changed, not for metadata-only changes (a write confirmed, the cache state).
 */
export function settingsStream(store: UserStore): Source<Settings> {
  return lasting((next, error) => {
    let synced = false;
    let last: string | undefined;
    return onSnapshot(
      userRef(store),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!synced) {
          if (snapshot.metadata.fromCache) return;
          synced = true;
        }
        const settings = parseSettings(snapshot.data()?.settings);
        // Settings are plain JSON values, read in one key order, so equal text is equal settings.
        const key = JSON.stringify(settings);
        if (key === last) return;
        last = key;
        next(settings);
      },
      error,
    );
  });
}

/** A change to some settings. Nested groups may be partial: `{ session: { newCards: 20 } }`. */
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
