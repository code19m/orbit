import { For, onSettled, Show } from 'solid-js';
import type { VocabContent } from '~/domain/content';
import type { Accent } from '~/domain/settings';
import { useApp } from '~/features/context';
import { chooseVoice, createVoices, speak, stopSpeaking } from '~/platform';
import { IconButton, showToast } from '~/ui';
import styles from './CardView.module.css';

const ACCENTS: Readonly<Record<Accent, { short: string; name: string }>> = {
  us: { short: 'US', name: 'American' },
  uk: { short: 'UK', name: 'British' },
};

const PLAY_FAILED = 'Could not play the word. Try again.';

/**
 * The IPA for both accents, the learner's accent first, each with a play button (ADR 0012).
 * The device's voice for the accent speaks at the learner's speed. A play button hides when
 * the device has no voice for its accent (architecture.md §8). A card the learner wrote may
 * have no IPA: an accent then shows its play button only, and with no voice either, nothing.
 */
export function Pronunciation(props: {
  term: string;
  ipa: VocabContent['ipa'];
  /** Highlighted as changed (CardView's `changed`). */
  changed?: boolean | undefined;
}) {
  const app = useApp();
  const voices = createVoices();
  const order = (): Accent[] => (app.settings().accent === 'uk' ? ['uk', 'us'] : ['us', 'uk']);
  const canPlay = (accent: Accent) =>
    chooseVoice(voices()[accent], app.prefs.voices()[accent]) !== undefined;
  const ipa = (accent: Accent) => props.ipa[accent].trim();
  const accents = () => order().filter((accent) => ipa(accent) !== '' || canPlay(accent));

  // Leaving the card stops its word, so it never plays over the next screen.
  let played = false;
  onSettled(() => () => {
    if (played) stopSpeaking();
  });

  const play = (accent: Accent) => {
    played = true;
    speak(props.term, {
      accent,
      rate: app.settings().speechRate,
      voiceURI: app.prefs.voices()[accent],
    }).catch(() => showToast({ message: PLAY_FAILED }));
  };

  return (
    <Show when={accents().length > 0}>
      <ul
        class={[styles.pronunciation, props.changed && styles.changed]}
        aria-label={props.changed ? 'Changed: Pronunciation' : 'Pronunciation'}
      >
        <For each={accents()}>
          {(accent) => (
            <li class={styles.accent}>
              <span class={styles.accentName} aria-hidden="true">
                {ACCENTS[accent].short}
              </span>
              <span class="visually-hidden">{ACCENTS[accent].name}</span>
              <Show when={ipa(accent)}>{(text) => <span class={styles.ipa}>{text()}</span>}</Show>
              <Show when={canPlay(accent)}>
                <IconButton
                  icon="volume"
                  label={`Play the ${ACCENTS[accent].name} pronunciation`}
                  size="compact"
                  round
                  class={styles.play}
                  onClick={() => play(accent)}
                />
              </Show>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}
