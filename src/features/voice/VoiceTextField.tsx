import { createEffect, createMemo, Match, Switch } from 'solid-js';
import type { LanguageCode } from '~/domain/content';
import type { FieldText, Writing } from '~/domain/voice';
import { languageName } from '~/features/common';
import { useApp } from '~/features/context';
import { deviceKind } from '~/platform';
import { IconButton, ShimmerText, TextField, type TextFieldProps } from '~/ui';
import { onePress, useUp } from './press';
import { VoiceModels, VoiceModelsMessage } from './VoiceModels';
import styles from './VoiceTextField.module.css';
import { createVoice } from './voice';

export interface VoiceTextFieldProps extends Omit<TextFieldProps, 'trailing'> {
  /** The one language that is spoken here. Without it: English and the learner's languages. */
  hears?: LanguageCode | undefined;
  /** What the field holds, which says how a few words are written. Default: text. */
  writes?: Writing | undefined;
  /** Without a microphone: nobody can speak what the field holds, such as phonetic letters. */
  silent?: boolean | undefined;
}

/** The fields that listen or write down the last words. The keys belong to the last of them. */
const active: object[] = [];

/**
 * A text field with a microphone (screens.md §1, Voice). The words come into the field while the
 * learner speaks, where the caret is, for them to check before saving. The microphone is hidden
 * where the browser cannot do it, and where no model on this device knows the field's language.
 */
export function VoiceTextField(props: VoiceTextFieldProps) {
  const app = useApp();
  let root: HTMLDivElement | undefined;
  let element: HTMLInputElement | HTMLTextAreaElement | undefined;
  let button: HTMLButtonElement | undefined;
  /** The line that offers the speech models. */
  let offer: HTMLDivElement | undefined;
  /** The focus is in that line, which takes it along when it goes. */
  let choosing = false;
  /** The learner has been in the field, so its caret is where they left it. */
  let touched = false;
  /** They were typing when they pressed the microphone. */
  let typing = false;
  /** They went on to something else while Orbit listened. */
  let left = false;
  /** The last words from here. Without the focus, a field does not keep the caret behind them. */
  let said: FieldText | undefined;

  const focused = () => element !== undefined && element === document.activeElement;
  /** Puts the caret behind the words, once the field shows them: after this update. */
  const follow = () =>
    queueMicrotask(() => {
      if (!element || !said) return;
      const { value, caret } = said;
      if (focused()) {
        element.setSelectionRange(caret, caret);
        said = undefined;
      }
      // A field of one line shows its start: follow the words.
      if (caret === value.length) element.scrollLeft = element.scrollWidth;
    });
  const languages = createMemo((): LanguageCode[] =>
    props.hears ? [props.hears] : ['en', ...app.settings().translationLanguages],
  );

  const speakable = createMemo(
    () => app.voice.supported && !props.silent && languages().some(app.voice.hears),
  );

  const voice = createVoice({
    voice: app.voice,
    languages,
    writes: () => props.writes ?? 'text',
    max: () => props.maxLength,
    disabled: () => props.disabled ?? false,
    field() {
      const { value } = props;
      if (said?.value === value) return { value, start: said.caret, end: said.caret };
      const start = (touched && element?.selectionStart) || 0;
      // Before the learner has been in the field, its caret means nothing: add to the end.
      if (!element || !touched) return { value, start: value.length, end: value.length };
      return { value, start, end: element.selectionEnd ?? start };
    },
    onWrite(text) {
      props.onChange(text.value);
      said = text;
      follow();
    },
    onEnd() {
      // On a phone the keyboard would open, so only someone who was typing gets it back.
      if (left || !(typing || deviceKind() === 'desktop')) return;
      const words = said;
      element?.focus({ preventScroll: true });
      said = words;
      follow();
    },
  });

  const status = createMemo(() => voice.state().status);
  const listening = createMemo(() => status() === 'listening');
  const busy = createMemo(() => status() === 'starting' || status() === 'finishing');
  const going = createMemo(() => listening() || busy());
  const offering = createMemo(() => status() === 'offered');
  const failure = () => {
    const state = voice.state();
    return state.status === 'failed' ? state.message : undefined;
  };

  createEffect(
    () => props.value,
    (value) => voice.changed(value),
  );
  createEffect(offering, (now) => {
    if (!now) {
      if (choosing && document.activeElement === document.body) {
        button?.focus({ preventScroll: true });
      }
      choosing = false;
      return;
    }
    const follow = ({ target }: FocusEvent) => {
      choosing = target instanceof Node && offer?.contains(target) === true;
    };
    window.addEventListener('focusin', follow);
    return () => window.removeEventListener('focusin', follow);
  });
  // Until it is over, Escape belongs to the voice: it must not close the sheet around the field.
  // So does Enter while Orbit listens: it must not save half a sentence. After that it saves what
  // the field shows, as it always does.
  createEffect(going, (on) => {
    if (!on) return;
    left = false;
    active.push(voice);
    const over = new AbortController();
    const until = { capture: true, signal: over.signal };
    const inside = (target: EventTarget | null) => target instanceof Node && root?.contains(target);
    window.addEventListener(
      'keydown',
      (event) => {
        const { key, target, repeat } = event;
        if (repeat || active.at(-1) !== voice) return;
        const ends = key === 'Enter' && inside(target) && status() === 'listening';
        if (key !== 'Escape' && !ends) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        useUp(key);
        if (key === 'Escape') voice.undo();
        else voice.finish();
      },
      until,
    );
    // Safari gives a button that is pressed no focus, so both tell that the learner went on.
    for (const type of ['focusin', 'pointerdown'] as const) {
      window.addEventListener(
        type,
        ({ target }) => {
          if (!inside(target)) left = true;
        },
        until,
      );
    }
    return () => {
      over.abort();
      active.splice(active.indexOf(voice), 1);
    };
  });

  const press = onePress(() => voice.toggle());
  const microphone = () => (
    // One button for all of it: focus stays when it changes.
    <IconButton
      ref={(node) => {
        button = node;
      }}
      icon={listening() ? 'stop' : 'mic'}
      label={listening() ? 'Stop listening' : 'Speak instead of typing'}
      variant={listening() ? 'listening' : 'ghost'}
      level={listening() ? voice.level() : undefined}
      size="compact"
      round
      disabled={props.disabled}
      aria-busy={busy() ? 'true' : undefined}
      onPointerDown={() => {
        if (!going()) typing = focused();
      }}
      onClick={press}
    />
  );

  return (
    <div
      class={[styles.root, props.class]}
      ref={(node) => {
        root = node;
      }}
    >
      <TextField
        {...props}
        class={undefined}
        ref={(node) => {
          element = node;
          node.addEventListener('focus', () => {
            touched = true;
            said = undefined;
          });
          props.ref?.(node);
        }}
        trailing={speakable() ? microphone() : undefined}
      />
      <Switch>
        <Match when={offering()}>
          <div
            class={styles.status}
            ref={(node) => {
              offer = node;
            }}
          >
            <span role="status">Voice input</span>
            <VoiceModels />
            <VoiceModelsMessage />
          </div>
        </Match>
        <Match when={listening()}>
          <p class={styles.status}>
            <span class={styles.now}>
              <span class={styles.dot} aria-hidden="true" />
              <span role="status">Listening</span>
            </span>
            <span>{languages().map(languageName).join(', ')}</span>
          </p>
        </Match>
        <Match when={status() === 'finishing'}>
          <p class={[styles.status, styles.late]}>
            <ShimmerText>Writing down what you said</ShimmerText>
          </p>
        </Match>
        <Match when={failure()}>
          {(message) => (
            <p class={[styles.status, styles.failed]} role="alert">
              {message()}
            </p>
          )}
        </Match>
      </Switch>
    </div>
  );
}
