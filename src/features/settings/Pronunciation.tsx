import { createSignal, For, onSettled, Show } from 'solid-js';
import { ACCENTS, type Accent, SPEECH_RATE_RANGE } from '~/domain/settings';
import { needsConnection } from '~/features/common';
import { useApp } from '~/features/context';
import { chooseVoice, createVoices, isSpeechSupported, speak, stopSpeaking } from '~/platform';
import { Button, SegmentedControl, Select, Skeleton, Stepper, showToast } from '~/ui';
import { PERCENT } from './format';
import styles from './Pronunciation.module.css';
import { Section } from './Section';
import type { Saver } from './saver';

const ACCENT_NAMES: Readonly<Record<Accent, string>> = { us: 'US', uk: 'UK' };
const ACCENT_OPTIONS = ACCENTS.map((accent) => ({ value: accent, label: ACCENT_NAMES[accent] }));

/** What Play a sample says. */
const SAMPLE = 'This is how Orbit says your words.';
const SAMPLE_FAILED = 'Could not play the sample. Try another voice.';
/**
 * Some browsers list the device's voices only a moment after the page asks (Chrome sends
 * voiceschanged). With no voice listed after this long, the device has none.
 */
const VOICES_WAIT_MS = 2000;

/**
 * Pronunciation (screens.md §9, ADR 0012): the accent and speed are account settings; the voice
 * for each accent belongs to this device (architecture.md §3), so it is kept in device prefs
 * and works offline. What the device cannot do is hidden, with a line that says why.
 */
export function Pronunciation(props: { saver: Saver }) {
  const app = useApp();
  const supported = isSpeechSupported();
  const voices = createVoices();
  const [waited, setWaited] = createSignal(false);
  // Until the list arrives, an empty one does not mean the device has no voices.
  const listed = () => voices().us.length + voices().uk.length > 0 || waited();
  let played = false;

  const play = (accent: Accent) => {
    played = true;
    speak(SAMPLE, {
      accent,
      rate: props.saver.shown().speechRate,
      voiceURI: app.prefs.voices()[accent],
    }).catch(() => showToast({ message: SAMPLE_FAILED }));
  };
  onSettled(() => {
    const wait = supported ? setTimeout(() => setWaited(true), VOICES_WAIT_MS) : undefined;
    return () => {
      clearTimeout(wait);
      // A sample still playing stops when the learner leaves the screen.
      if (played) stopSpeaking();
    };
  });

  return (
    <Section
      title="Pronunciation"
      saved={props.saver.saved() === 'pronunciation'}
      offline={needsConnection('Saving')}
    >
      <SegmentedControl
        label="Accent"
        description="Orbit plays words in this accent first."
        options={ACCENT_OPTIONS}
        value={props.saver.shown().accent}
        onChange={(accent) => void props.saver.save('pronunciation', { accent })}
        disabled={!app.online()}
      />
      <Show
        when={supported}
        fallback={
          <p class={styles.note}>
            This browser cannot play words aloud, so pronunciation is not available here.
          </p>
        }
      >
        <div class={styles.voices}>
          <For each={ACCENTS}>
            {(accent) => {
              const list = () => voices()[accent];
              const chosen = () => chooseVoice(list(), app.prefs.voices()[accent]);
              return (
                <Show
                  when={chosen()}
                  fallback={
                    <Show
                      when={listed()}
                      fallback={
                        <div class={styles.voiceLoading} aria-hidden="true">
                          <Skeleton width="30%" height="var(--text-small)" />
                          <Skeleton height="var(--size-control)" class={styles.fieldSkeleton} />
                        </div>
                      }
                    >
                      <p class={styles.note}>
                        This device has no {ACCENT_NAMES[accent]} English voice. You can add one in
                        the device's speech settings.
                      </p>
                    </Show>
                  }
                >
                  {(voice) => (
                    <div class={styles.voice}>
                      <Select
                        label={`${ACCENT_NAMES[accent]} voice`}
                        options={list().map((option) => ({
                          value: option.voiceURI,
                          label: option.name,
                        }))}
                        value={voice().voiceURI}
                        onChange={(uri) => {
                          app.prefs.setVoice(accent, uri);
                          props.saver.savedHere('pronunciation');
                        }}
                        class={styles.voicePicker}
                      />
                      <Button
                        variant="secondary"
                        size="medium"
                        icon="volume"
                        aria-label={`Play a sample of the ${ACCENT_NAMES[accent]} voice`}
                        onClick={() => play(accent)}
                        class={styles.play}
                      >
                        Play a sample
                      </Button>
                    </div>
                  )}
                </Show>
              );
            }}
          </For>
          <p class={styles.note}>Voices come from this device and are saved on it only.</p>
        </div>
        <Stepper
          label="Speed"
          description="100% is normal speed."
          value={props.saver.shown().speechRate}
          min={SPEECH_RATE_RANGE.min}
          max={SPEECH_RATE_RANGE.max}
          step={0.1}
          formatOptions={PERCENT}
          onChange={(speechRate) => void props.saver.save('pronunciation', { speechRate })}
          disabled={!app.online()}
        />
      </Show>
    </Section>
  );
}
