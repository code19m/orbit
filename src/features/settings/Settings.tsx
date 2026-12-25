import { createSignal, Loading, Repeat, Show } from 'solid-js';
import { exportData } from '~/data/export';
import {
  NEW_CARD_LIMITS,
  RETENTION_RANGE,
  type Settings as SettingsValue,
} from '~/domain/settings';
import { needsConnection, Waiting } from '~/features/common';
import { UnsavedError, useApp } from '~/features/context';
import { downloadFile } from '~/platform';
import { Button, Field, Fields, Hint, SegmentedControl, Stepper, showToast } from '~/ui';
import { AboutMe } from './AboutMe';
import { PERCENT } from './format';
import { Pronunciation } from './Pronunciation';
import { Section, SectionSkeleton } from './Section';
import styles from './Settings.module.css';
import { SignOutSheet } from './SignOutSheet';
import { createSaver, type Saver } from './saver';
import { Topics } from './Topics';
import { Translations } from './Translations';
import { Voice } from './Voice';

const EXPORT_FAILED = 'Could not export your data. Try again.';
const SIGN_OUT_FAILED = 'Could not sign out. Try again in a moment.';
/** Said once at the top of the page while offline; each group repeats it for screen readers. */
const OFFLINE = 'Saving and exporting need a connection.';

const NEW_CARD_OPTIONS = NEW_CARD_LIMITS.map((count) => ({
  value: String(count),
  label: String(count),
}));
const THEME_OPTIONS: { value: SettingsValue['theme']; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** Settings (screens.md §9): one page of groups, each change saved at once. */
export function Settings() {
  const app = useApp();
  const saver = createSaver(app);
  return (
    <div class={styles.page}>
      <Show when={!app.online()}>
        <p class={styles.offline}>{OFFLINE}</p>
      </Show>
      {/* These wait for what is stored, never the defaults (settingsStream). Export and Sign
          out need none of it, so they work meanwhile. */}
      <Loading
        fallback={
          <Waiting>
            <SettingsSkeleton />
          </Waiting>
        }
      >
        <Translations saver={saver} />
        <AboutMe saver={saver} />
        <Practice saver={saver} />
        <MemoryTargets saver={saver} />
        <Pronunciation saver={saver} />
        <Voice />
        <Appearance saver={saver} />
        <Topics saver={saver} />
      </Loading>
      <YourData />
      <Account />
    </div>
  );
}

/** Groups in the shape of the page, while the settings load. */
function SettingsSkeleton() {
  return (
    <div class={styles.page} aria-busy="true">
      <span class="visually-hidden" role="status">
        Loading
      </span>
      <Repeat count={3}>{() => <SectionSkeleton />}</Repeat>
    </div>
  );
}

function Practice(props: { saver: Saver }) {
  const session = () => props.saver.shown.session;
  return (
    <Section
      title="Practice"
      saved={props.saver.saved() === 'practice'}
      offline={needsConnection('Saving')}
    >
      <Fields>
        <SegmentedControl
          label="New cards at once"
          hint={
            <Hint
              about="New cards at once"
              text="The next new cards come when you know these. 0 turns new cards off."
            />
          }
          options={NEW_CARD_OPTIONS}
          value={String(session().newCards)}
          onChange={(value) => {
            const newCards = NEW_CARD_LIMITS.find((option) => String(option) === value);
            if (newCards !== undefined)
              void props.saver.save('practice', { session: { newCards } });
          }}
          disabled={!props.saver.open()}
        />
      </Fields>
    </Section>
  );
}

function MemoryTargets(props: { saver: Saver }) {
  const retention = () => props.saver.shown.retention;
  return (
    <Section
      title="Memory targets"
      hint="The chance that you still remember a card when it comes back. Higher means more reviews. A change applies to each card from its next review."
      saved={props.saver.saved() === 'memory'}
      offline={needsConnection('Saving')}
    >
      <Fields>
        <Stepper
          label="Recognize"
          hint={<Hint about="Recognize" text="Cards you want to understand when you meet them." />}
          value={retention().recognize}
          min={RETENTION_RANGE.min}
          max={RETENTION_RANGE.max}
          step={0.01}
          formatOptions={PERCENT}
          onChange={(recognize) => void props.saver.save('memory', { retention: { recognize } })}
          disabled={!props.saver.open()}
        />
        <Stepper
          label="Master"
          hint={<Hint about="Master" text="Cards you want to use or explain yourself." />}
          value={retention().master}
          min={RETENTION_RANGE.min}
          max={RETENTION_RANGE.max}
          step={0.01}
          formatOptions={PERCENT}
          onChange={(master) => void props.saver.save('memory', { retention: { master } })}
          disabled={!props.saver.open()}
        />
      </Fields>
    </Section>
  );
}

function Appearance(props: { saver: Saver }) {
  // The saver also shows a theme on its way across the app (createSaver).
  const theme = () => props.saver.shown.theme;
  return (
    <Section
      title="Appearance"
      saved={props.saver.saved() === 'appearance'}
      offline={needsConnection('Saving')}
    >
      <Fields>
        <SegmentedControl
          label="Theme"
          hint={
            <Hint about="Theme" text="System follows the light or dark setting of your device." />
          }
          options={THEME_OPTIONS}
          value={theme()}
          onChange={(value) => void props.saver.save('appearance', { theme: value })}
          disabled={!props.saver.open()}
        />
      </Fields>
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
      <Fields>
        <Field
          label="Everything you saved"
          hint={
            <Hint
              about="Everything you saved"
              text="One JSON file with everything you saved: items, cards, reviews, topics and settings."
            />
          }
        >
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
        </Field>
        <AiPrivacy />
      </Fields>
    </Section>
  );
}

/**
 * What the AI is sent (ai/client.ts), and what Google's terms for its free tier say: ADR 0005,
 * https://aistudio.google.com/docs/terms ("Unpaid Services"). In view, not behind a hint: the
 * learner should meet it without looking for it.
 */
function AiPrivacy() {
  return (
    <dl class={styles.privacy}>
      <div class={styles.fact}>
        <dt class={styles.term}>Sent to the AI</dt>
        <dd>What you capture, About me, your questions, practice sentences</dd>
      </div>
      <div class={styles.fact}>
        <dt class={styles.term}>Received by</dt>
        <dd>Google, Gemini API, free tier</dd>
      </div>
      <div class={styles.fact}>
        <dt class={styles.term}>Used by Google</dt>
        <dd>To improve its products; human reviewers may read it</dd>
      </div>
    </dl>
  );
}

function Account() {
  const app = useApp();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  // Changes that signing out would lose: the learner decides.
  const [unsaved, setUnsaved] = createSignal(0);
  const [asking, setAsking] = createSignal(false);
  let inFlight = false;

  const signOut = async (anyway: boolean) => {
    if (inFlight) return;
    inFlight = true;
    setBusy(true);
    setFailed(false);
    try {
      await app.signOut(anyway);
    } catch (error) {
      const losing = error instanceof UnsavedError;
      if (losing) setUnsaved(error.count);
      setAsking(losing);
      setFailed(!losing);
    } finally {
      inFlight = false;
      setBusy(false);
    }
  };

  return (
    <Section title="Account">
      <Fields>
        <Field label={app.account().email ?? app.account().name ?? 'Signed in with Google'}>
          <Button
            variant="secondary"
            size="medium"
            icon="log-out"
            busy={busy()}
            onClick={() => void signOut(false)}
          >
            Sign out
          </Button>
        </Field>
        <Show when={failed()}>
          <p class={styles.error} role="alert">
            {SIGN_OUT_FAILED}
          </p>
        </Show>
      </Fields>
      <SignOutSheet
        open={asking()}
        onOpenChange={setAsking}
        count={unsaved()}
        busy={busy()}
        onSignOut={() => void signOut(true)}
      />
    </Section>
  );
}
