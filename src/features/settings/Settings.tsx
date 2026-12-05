import { createSignal, For, Loading, Show } from 'solid-js';
import { exportData } from '~/data/export';
import {
  NEW_CARD_LIMITS,
  RETENTION_RANGE,
  SESSION_MINUTES,
  type Settings as SettingsValue,
} from '~/domain/settings';
import { needsConnection } from '~/features/common';
import { useApp } from '~/features/context';
import { downloadFile } from '~/platform';
import { Button, SegmentedControl, Skeleton, Stepper, Surface, showToast } from '~/ui';
import { AboutMe } from './AboutMe';
import { PERCENT } from './format';
import { Pronunciation } from './Pronunciation';
import { Section } from './Section';
import styles from './Settings.module.css';
import { createSaver, type Saver } from './saver';
import { Topics } from './Topics';
import { Translations } from './Translations';

const EXPORT_FAILED = 'Could not export your data. Try again.';
const SIGN_OUT_FAILED = 'Could not sign out. Try again in a moment.';
/** Said once at the top of the page while offline; each group repeats it for screen readers. */
const OFFLINE = 'No connection. Saving and exporting need the internet.';

const MINUTE_OPTIONS = SESSION_MINUTES.map((minutes) => ({
  value: String(minutes),
  label: `${minutes} min`,
}));
const NEW_CARD_OPTIONS = NEW_CARD_LIMITS.map((count) => ({
  value: String(count),
  label: String(count),
}));
const THEME_OPTIONS: { value: SettingsValue['theme']; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];
/** What the chosen theme does. */
const THEME_DESCRIPTIONS: Readonly<Record<SettingsValue['theme'], string>> = {
  system: 'Orbit follows the light or dark setting of your device.',
  light: "Orbit stays light, whatever your device's setting.",
  dark: "Orbit stays dark, whatever your device's setting.",
};

/** Settings (screens.md §9): one page of groups, each change saved at once. */
export function Settings() {
  const app = useApp();
  const saver = createSaver(app);
  return (
    <div class={styles.page}>
      <Show when={!app.online()}>
        <p class={styles.offline}>{OFFLINE}</p>
      </Show>
      {/* The groups that show settings wait for the stored ones, never the defaults
          (settingsStream). Topics wait for their own list; Export and Sign out need no
          settings, so they work meanwhile. */}
      <Loading fallback={<SettingsSkeleton />}>
        <Translations saver={saver} />
        <AboutMe saver={saver} />
        <Practice saver={saver} />
        <MemoryTargets saver={saver} />
        <Pronunciation saver={saver} />
        <Appearance saver={saver} />
      </Loading>
      <Topics saver={saver} />
      <YourData />
      <Account />
    </div>
  );
}

/** Groups in the shape of the page, while the settings load. */
function SettingsSkeleton() {
  return (
    <div class={styles.skeleton} aria-busy="true">
      <span class="visually-hidden" role="status">
        Loading
      </span>
      <For each={[0, 1, 2]}>
        {() => (
          <div class={styles.skeletonGroup}>
            <Skeleton width="40%" height="var(--text-title)" />
            <Surface class={styles.skeletonBody}>
              <Skeleton width="55%" />
              <Skeleton height="var(--size-touch)" class={styles.skeletonControl} />
              <Skeleton width="75%" />
            </Surface>
          </div>
        )}
      </For>
    </div>
  );
}

function Practice(props: { saver: Saver }) {
  const app = useApp();
  const session = () => props.saver.shown().session;
  return (
    <Section
      title="Practice"
      saved={props.saver.saved() === 'practice'}
      offline={needsConnection('Saving')}
    >
      <SegmentedControl
        label="Session length"
        description="About how long one session takes. Due cards come first."
        options={MINUTE_OPTIONS}
        value={String(session().minutes)}
        onChange={(value) => {
          const minutes = SESSION_MINUTES.find((option) => String(option) === value);
          if (minutes !== undefined) void props.saver.save('practice', { session: { minutes } });
        }}
        disabled={!app.online()}
      />
      <SegmentedControl
        label="New cards per session"
        description="New cards fill the time that due cards leave. 0 turns them off."
        options={NEW_CARD_OPTIONS}
        value={String(session().newCards)}
        onChange={(value) => {
          const newCards = NEW_CARD_LIMITS.find((option) => String(option) === value);
          if (newCards !== undefined) void props.saver.save('practice', { session: { newCards } });
        }}
        disabled={!app.online()}
      />
    </Section>
  );
}

function MemoryTargets(props: { saver: Saver }) {
  const app = useApp();
  const retention = () => props.saver.shown().retention;
  return (
    <Section
      title="Memory targets"
      saved={props.saver.saved() === 'memory'}
      offline={needsConnection('Saving')}
    >
      <p class={styles.note}>
        The chance that you still remember a card when it comes back. Higher means more reviews and
        stronger memory. A change applies to every card from its next review.
      </p>
      <Stepper
        label="Recognize"
        description="Cards you want to understand when you meet them."
        value={retention().recognize}
        min={RETENTION_RANGE.min}
        max={RETENTION_RANGE.max}
        step={0.01}
        formatOptions={PERCENT}
        onChange={(recognize) => void props.saver.save('memory', { retention: { recognize } })}
        disabled={!app.online()}
      />
      <Stepper
        label="Master"
        description="Cards you want to use or explain yourself."
        value={retention().master}
        min={RETENTION_RANGE.min}
        max={RETENTION_RANGE.max}
        step={0.01}
        formatOptions={PERCENT}
        onChange={(master) => void props.saver.save('memory', { retention: { master } })}
        disabled={!app.online()}
      />
    </Section>
  );
}

function Appearance(props: { saver: Saver }) {
  const app = useApp();
  // The saver also shows a theme on its way across the app (createSaver).
  const theme = () => props.saver.shown().theme;
  return (
    <Section
      title="Appearance"
      saved={props.saver.saved() === 'appearance'}
      offline={needsConnection('Saving')}
    >
      <SegmentedControl
        label="Theme"
        description={THEME_DESCRIPTIONS[theme()]}
        options={THEME_OPTIONS}
        value={theme()}
        onChange={(value) => void props.saver.save('appearance', { theme: value })}
        disabled={!app.online()}
      />
    </Section>
  );
}

/** The date in the file name, as the learner's calendar shows it: 2026-12-05. */
function localDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function YourData() {
  const app = useApp();
  const [exporting, setExporting] = createSignal(false);
  // Read by the handler: the signal shows a new value only after the next flush.
  let inFlight = false;

  const exportAll = async () => {
    if (inFlight || !app.online()) return;
    inFlight = true;
    setExporting(true);
    try {
      const now = app.now();
      const data = await exportData(app.store, now);
      const json = JSON.stringify(data, null, 2);
      downloadFile(
        `orbit-export-${localDate(now)}.json`,
        new Blob([json], { type: 'application/json' }),
      );
    } catch {
      showToast({ message: EXPORT_FAILED });
    } finally {
      inFlight = false;
      setExporting(false);
    }
  };

  return (
    <Section title="Your data" offline={needsConnection('Exporting')}>
      <div class={styles.action}>
        <Button
          variant="secondary"
          size="medium"
          icon="download"
          busy={exporting()}
          disabled={!app.online()}
          onClick={exportAll}
        >
          Export all data
        </Button>
        <p class={styles.note}>A JSON file with everything you saved.</p>
      </div>
      {/* What the AI is sent (ai/client.ts), and what Google's terms for its free tier say:
          ADR 0005, ADR 0012, https://aistudio.google.com/docs/terms ("Unpaid Services"). */}
      <p class={styles.note}>
        To write and check cards, Orbit sends Google's Gemini API the text you capture, About me,
        your questions to the AI and the sentences you write in practice. To write down what you
        say, it sends your voice clips. On the free tier that Orbit uses, Google uses all of this to
        improve its products, and human reviewers may read it.
      </p>
    </Section>
  );
}

function Account() {
  const app = useApp();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  let inFlight = false;

  const signOut = async () => {
    if (inFlight) return;
    inFlight = true;
    setBusy(true);
    setFailed(false);
    try {
      await app.signOut();
    } catch {
      setFailed(true);
    } finally {
      inFlight = false;
      setBusy(false);
    }
  };

  return (
    <Section title="Account">
      <Show
        when={app.account().email ?? app.account().name}
        fallback={<p class={styles.account}>Signed in with Google.</p>}
      >
        {(who) => (
          <p class={styles.account}>
            Signed in as <span class={styles.email}>{who()}</span>
          </p>
        )}
      </Show>
      <div class={styles.action}>
        <Button variant="secondary" size="medium" icon="log-out" busy={busy()} onClick={signOut}>
          Sign out
        </Button>
        <Show when={failed()}>
          <p class={styles.error} role="alert">
            {SIGN_OUT_FAILED}
          </p>
        </Show>
      </div>
    </Section>
  );
}
