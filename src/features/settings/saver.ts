import { type Accessor, createMemo, createSignal } from 'solid-js';
import { type SettingsChange, updateSettings } from '~/data/settings';
import type { Settings } from '~/domain/settings';
import { SAVE_FAILED } from '~/features/common';
import type { AppServices } from '~/features/context';
import { showToast } from '~/ui';

/** The groups of the Settings screen whose changes show a "Saved" status. */
export type SectionId =
  | 'translations'
  | 'about'
  | 'practice'
  | 'memory'
  | 'pronunciation'
  | 'appearance';

export interface Saver {
  /** The settings to show: the stored ones, with the changes still on their way. */
  shown: Accessor<Settings>;
  /**
   * Saves a change at once. Resolves true once it is stored, and false when it failed (the
   * learner is told) or the app is offline (the controls say why).
   */
  save(section: SectionId, change: SettingsChange): Promise<boolean>;
  /** A change kept on this device only, such as a voice: it is already saved. */
  savedHere(section: SectionId): void;
  /** The section whose last change is saved, for its quiet "Saved" status. */
  saved: Accessor<SectionId | null>;
}

const groups = (a: SettingsChange, b: SettingsChange) => ({
  ...((a.session || b.session) && { session: { ...a.session, ...b.session } }),
  ...((a.retention || b.retention) && { retention: { ...a.retention, ...b.retention } }),
});

/** Two changes as one; the later one wins field by field, also inside a group. */
const merged = (a: SettingsChange, b: SettingsChange): SettingsChange => ({
  ...a,
  ...b,
  ...groups(a, b),
});

/** Settings with a change applied, as Firestore's merged write stores it. */
const withChange = (settings: Settings, change: SettingsChange): Settings => ({
  ...settings,
  ...change,
  session: { ...settings.session, ...change.session },
  retention: { ...settings.retention, ...change.retention },
});

/**
 * Saves settings one write at a time, in the order the learner made the changes. Changes made
 * while a write is on its way are merged and sent together once it settles. A burst of clicks
 * therefore ends with the last choice stored, whatever order the network would have answered
 * in, and costs at most two writes.
 *
 * Each control shows its change at once. When the write lands, the stored settings already
 * show it (Firestore reports a local write to its listeners before the server confirms it).
 * When it fails, the control falls back to the stored value and a toast says so.
 */
export function createSaver(app: AppServices): Saver {
  // Plain variables, not signals: a signal shows a new value only after the next flush.
  let sending: SettingsChange | null = null;
  let queued: SettingsChange = {};
  let waiting: ((stored: boolean) => void)[] = [];
  let latest: SectionId | null = null;
  const [pending, setPending] = createSignal<SettingsChange>({});
  const [saved, setSaved] = createSignal<SectionId | null>(null);

  const send = async () => {
    const change = queued;
    const done = waiting;
    sending = change;
    queued = {};
    waiting = [];
    let stored = true;
    try {
      await updateSettings(app.store, change, app.now());
    } catch {
      stored = false;
      showToast({ message: SAVE_FAILED });
    }
    sending = null;
    // Only the newer changes are left to show; a failed one shows the stored value again.
    setPending(queued);
    for (const resolve of done) resolve(stored);
    if (waiting.length > 0) void send();
    else if (stored) setSaved(latest);
  };

  return {
    shown: createMemo(() => withChange(app.settings(), pending())),
    saved,
    save(section, change) {
      if (!app.online()) return Promise.resolve(false);
      latest = section;
      setSaved(null);
      queued = merged(queued, change);
      setPending(merged(sending ?? {}, queued));
      const result = new Promise<boolean>((resolve) => waiting.push(resolve));
      if (sending === null) void send();
      return result;
    },
    savedHere(section) {
      latest = section;
      // While a write is on its way, its end shows the status.
      setSaved(sending === null ? section : null);
    },
  };
}
