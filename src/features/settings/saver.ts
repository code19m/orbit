import { type Accessor, createMemo, createProjection, createSignal } from 'solid-js';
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
  | 'appearance'
  | 'topics';

export interface Saver {
  /**
   * The settings to show: the stored ones, with the changes still on their way. A store: a
   * reader runs again only when the setting it reads changes, so words saved in About me, for
   * one, do not run every control of the screen again.
   */
  shown: Settings;
  /**
   * Whether a change can be saved: with a connection, and with the settings from the server. A
   * change made from this device's copy, such as an old list of languages, would store the rest
   * of that copy too.
   */
  open: Accessor<boolean>;
  /**
   * Saves a change at once. Resolves true once it is stored, and false when it failed (the
   * learner is told) or while nothing can be saved (the controls say why).
   */
  save(section: SectionId, change: SettingsChange): Promise<boolean>;
  /**
   * A change saved without this saver, such as a voice kept on this device or a topic renamed:
   * it is already saved.
   */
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
  // The sections with changes in the next write; the section whose "Saved" shows.
  let queuedSections = new Set<SectionId>();
  let latest: SectionId | null = null;
  let status: SectionId | null = null;
  const [pending, setPending] = createSignal<SettingsChange>({});
  const [saved, setSaved] = createSignal<SectionId | null>(null);
  const open = createMemo(() => app.online() && app.synced());

  const showSaved = (section: SectionId | null) => {
    status = section;
    setSaved(section);
  };
  // A theme among the changes on their way shows across the app at once, also after the
  // learner leaves Settings: the stored settings have it only once its write is sent, which
  // may wait for an earlier write.
  const showPending = (change: SettingsChange) => {
    setPending(change);
    app.showTheme(change.theme);
  };

  const send = async () => {
    const change = queued;
    const sections = queuedSections;
    const done = waiting;
    sending = change;
    queued = {};
    queuedSections = new Set();
    waiting = [];
    let stored = true;
    try {
      await updateSettings(app.store, change, app.now());
    } catch {
      stored = false;
      showToast({ message: SAVE_FAILED });
      // A section's "Saved" no longer holds when one of its changes failed (a voice chosen
      // while the accent was on its way).
      if (status !== null && sections.has(status)) showSaved(null);
    }
    sending = null;
    // Only the newer changes are left to show; a failed one shows the stored value again.
    showPending(queued);
    for (const resolve of done) resolve(stored);
    if (waiting.length > 0) void send();
    else if (stored) showSaved(latest);
  };

  return {
    shown: createProjection(() => withChange(app.settings(), pending())),
    open,
    saved,
    save(section, change) {
      if (!open()) return Promise.resolve(false);
      latest = section;
      showSaved(null);
      queued = merged(queued, change);
      queuedSections.add(section);
      showPending(merged(sending ?? {}, queued));
      const result = new Promise<boolean>((resolve) => waiting.push(resolve));
      if (sending === null) void send();
      return result;
    },
    savedHere(section) {
      latest = section;
      // Saved already, whatever happens to a write of another section still on its way.
      showSaved(section);
    },
  };
}
