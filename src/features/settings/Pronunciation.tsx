import { createSignal, For, onSettled, Show } from 'solid-js';
import { ACCENTS, type Accent, SPEECH_RATE_RANGE } from '~/domain/settings';
import { needsConnection } from '~/features/common';
import { useApp } from '~/features/context';
import { chooseVoice, createVoices, isSpeechSupported, speak, stopSpeaking } from '~/platform';
import {
  Field,
  Fields,
  Hint,
  IconButton,
  SegmentedControl,
  Select,
  Skeleton,
  Stepper,
  showToast,
} from '~/ui';
import { PERCENT } from './format';
import styles from './Pronunciation.module.css';
import { Section } from './Section';
import type { Saver } from './saver';

const ACCENT_NAMES: Readonly<Record<Accent, string>> = { us: 'US', uk: 'UK' };
const ACCENT_OPTIONS = ACCENTS.map((accent) => ({ value: accent, label: ACCENT_NAMES[accent] }));

const FROM_THIS_DEVICE =
  "Voices come from this device, and your choice is saved on it only. The device's speech settings may have more natural ones to add.";
const ADD_A_VOICE = "You can add a voice in the device's speech settings.";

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
      rate: props.saver.shown.speechRate,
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
      <Fields>
        <SegmentedControl
          label="Accent"
          hint={<Hint about="Accent" text="Orbit plays words in this accent first." />}
          options={ACCENT_OPTIONS}
          value={props.saver.shown.accent}
          onChange={(accent) => void props.saver.save('pronunciation', { accent })}
          disabled={!props.saver.open()}
        />
        <Show
          when={supported}
          fallback={<p class={styles.note}>This browser cannot play words aloud.</p>}
        >
          <For each={ACCENTS}>
            {(accent) => {
              const name = `${ACCENT_NAMES[accent]} voice`;
              const list = () => voices()[accent];
              const chosen = () => chooseVoice(list(), app.prefs.voices()[accent]);
              return (
                <Show
                  when={chosen()}
                  fallback={
                    <Show
                      when={listed()}
                      fallback={<Skeleton height="var(--size-control)" class={styles.coming} />}
                    >
                      <Field label={name} hint={<Hint about={name} text={ADD_A_VOICE} />}>
                        None on this device
                      </Field>
                    </Show>
                  }
                >
                  {(voice) => (
                    <div class={styles.voice}>
                      <Select
                        label={name}
                        hint={<Hint about={name} text={FROM_THIS_DEVICE} />}
                        options={list().map((option) => ({
                          value: option.voiceURI,
                          label: option.name,
                        }))}
                        value={voice().voiceURI}
                        onChange={(uri) => {
                          app.prefs.setVoice(accent, uri);
                          props.saver.savedHere('pronunciation');
                        }}
                        class={styles.picker}
                      />
                      <IconButton
                        icon="volume"
                        variant="soft"
                        label={`Play a sample of the ${name}`}
                        onClick={() => play(accent)}
                        class={styles.play}
                      />
                    </div>
                  )}
                </Show>
              );
            }}
          </For>
          <Stepper
            label="Speed"
            value={props.saver.shown.speechRate}
            min={SPEECH_RATE_RANGE.min}
            max={SPEECH_RATE_RANGE.max}
            step={0.1}
            formatOptions={PERCENT}
            onChange={(speechRate) => void props.saver.save('pronunciation', { speechRate })}
            disabled={!props.saver.open()}
          />
        </Show>
      </Fields>
    </Section>
  );
}
