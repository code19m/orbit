import { createEffect, createSignal, onSettled } from 'solid-js';
import { LIMITS } from '~/domain/model';
import { needsConnection } from '~/features/common';
import { useApp } from '~/features/context';
import { VoiceTextField } from '~/features/voice';
import { Section } from './Section';
import type { Saver } from './saver';

/** A pause in typing this long saves the text; leaving the field saves it at once. */
const PAUSE_MS = 1000;

/** About me (screens.md §9), saved without a Save button. */
export function AboutMe(props: { saver: Saver }) {
  const app = useApp();
  // The text last known to be stored, and the text in the field. Plain variables: a signal
  // shows a new value only after the next flush, and the field may be gone when it is read.
  let stored: string | undefined;
  let current = '';
  let timer: ReturnType<typeof setTimeout> | undefined;

  // The field follows the stored text only while it holds no unsaved words. A save that lands,
  // or a change from another device, never replaces what the learner is still typing.
  const [text, setText] = createSignal<string>((previous) => {
    const next = app.settings().aboutMe;
    if (previous !== undefined && previous !== stored) return previous;
    stored = next;
    current = next;
    return next;
  });

  const save = async () => {
    clearTimeout(timer);
    timer = undefined;
    const value = current;
    // Nothing to save before the stored text is known, or when the field still shows it.
    if (stored === undefined || value === stored) return;
    if (await props.saver.save('about', { aboutMe: value })) stored = value;
  };

  const onChange = (value: string) => {
    current = value;
    setText(value);
    clearTimeout(timer);
    timer = setTimeout(() => void save(), PAUSE_MS);
  };

  // Words that could not be saved while offline are saved when the connection returns.
  createEffect(
    () => app.online(),
    (online) => {
      if (online) void save();
    },
  );
  // Leaving the screen during a pause still saves what was typed.
  onSettled(() => () => {
    if (timer !== undefined) void save();
  });

  return (
    <Section
      title="About me"
      saved={props.saver.saved() === 'about'}
      offline={needsConnection('Saving')}
    >
      <VoiceTextField
        label="About me"
        hideLabel
        description="A few lines about you. The AI uses them to write examples that fit your life."
        placeholder="For example, your work, your city and what you like"
        value={text()}
        onChange={onChange}
        multiline
        rows={3}
        maxLength={LIMITS.aboutMe}
        disabled={!app.online()}
        ref={(node) => node.addEventListener('blur', () => void save())}
      />
    </Section>
  );
}
