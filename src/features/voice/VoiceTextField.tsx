import { createMemo, Match, Show, Switch } from 'solid-js';
import { cutText } from '~/domain/text';
import { useApp } from '~/features/context';
import { blobToBase64, isRecordingSupported } from '~/platform';
import { Button, IconButton, ShimmerText, TextField, type TextFieldProps } from '~/ui';
import styles from './VoiceTextField.module.css';
import { createVoice, formatElapsed, insertText } from './voice';

export type VoiceTextFieldProps = Omit<TextFieldProps, 'trailing'>;

/**
 * A text field with a microphone (screens.md §1, Voice). What was said is put where the caret
 * is, for the learner to check before saving. The microphone is hidden where recording is not
 * supported, and waits while offline, because writing it down needs the AI.
 */
export function VoiceTextField(props: VoiceTextFieldProps) {
  const app = useApp();
  const supported = isRecordingSupported();
  let element: HTMLInputElement | HTMLTextAreaElement | undefined;
  let touched = false;

  const voice = createVoice({
    transcribe: async (clip, signal) =>
      app.ai.transcribe(
        {
          audio: await blobToBase64(clip.blob),
          mimeType: clip.mimeType,
          languages: app.settings().translationLanguages,
        },
        { signal },
      ),
    onText: (text) => {
      // Before the learner has been in the field, its caret means nothing: add to the end.
      const selection =
        element && touched
          ? { start: element.selectionStart ?? 0, end: element.selectionEnd ?? 0 }
          : null;
      const next = insertText(props.value, text, selection);
      const value = props.maxLength ? cutText(next.value, props.maxLength) : next.value;
      props.onChange(value);
      queueMicrotask(() => {
        element?.focus();
        const caret = Math.min(next.caret, value.length);
        element?.setSelectionRange(caret, caret);
      });
    },
  });

  const status = createMemo(() => voice.state().status);
  const recording = createMemo(() => {
    const current = voice.state();
    return current.status === 'recording' ? current : null;
  });
  const failed = createMemo(() => {
    const current = voice.state();
    return current.status === 'failed' ? current : null;
  });
  const offline = () => !app.online();
  const microphone = () => (
    <Switch>
      <Match when={status() === 'recording'}>
        <IconButton
          icon="stop"
          label="Stop recording"
          variant="recording"
          size="compact"
          round
          onClick={() => voice.toggle()}
        />
      </Match>
      <Match when={true}>
        <IconButton
          icon="mic"
          label={
            offline() ? 'Speak instead of typing. Needs a connection.' : 'Speak instead of typing'
          }
          variant="ghost"
          size="compact"
          round
          disabled={offline() || props.disabled}
          aria-busy={status() === 'starting' || status() === 'transcribing' ? 'true' : undefined}
          onClick={() => {
            if (status() !== 'starting' && status() !== 'transcribing') voice.toggle();
          }}
        />
      </Match>
    </Switch>
  );

  return (
    <div class={[styles.root, props.class]}>
      <TextField
        {...props}
        class={undefined}
        ref={(node) => {
          element = node;
          node.addEventListener('focus', () => {
            touched = true;
          });
          props.ref?.(node);
        }}
        trailing={supported ? microphone() : undefined}
      />
      <Switch>
        <Match when={recording()}>
          {(current) => (
            <p class={styles.status}>
              <span class={styles.dot} aria-hidden="true" />
              <span role="status">Recording</span>
              <span class={styles.time} aria-hidden="true">
                {formatElapsed(current().elapsedMs)}
              </span>
            </p>
          )}
        </Match>
        <Match when={status() === 'transcribing'}>
          <p class={styles.status}>
            <ShimmerText>Writing down what you said</ShimmerText>
          </p>
        </Match>
        <Match when={failed()}>
          {(current) => (
            <div class={styles.failed}>
              <p role="alert">{current().message}</p>
              <Show when={current().clip}>
                <Button size="small" variant="ghost" icon="refresh" onClick={() => voice.retry()}>
                  Try again
                </Button>
              </Show>
            </div>
          )}
        </Match>
      </Switch>
    </div>
  );
}
