import { createMemo, onCleanup, Show, untrack } from 'solid-js';
import { needsConnection } from '~/features/common';
import { useApp } from '~/features/context';
import { Button, showToast } from '~/ui';
import { onePress } from './press';
import styles from './VoiceModels.module.css';

const FAILURES = {
  connection: 'Could not download. Check your connection and try again.',
  space: 'There is no room on this device. Free some space and try again.',
} as const;

/**
 * The speech models for the learner's languages (ADR 0021): their size, and one button that
 * downloads them, cancels that, or, where they are `removable`, removes them. The rest of the
 * row is the caller's, with a {@link VoiceModelsMessage} below it.
 */
export function VoiceModels(props: { removable?: boolean | undefined }) {
  const app = useApp();
  const waitsForConnection = useWaitsForConnection();
  const files = app.voice.files;
  const state = createMemo(() => files().state);
  /** How much of the download has come. */
  const percent = () => {
    const now = files();
    return now.state === 'downloading' ? Math.round((100 * now.received) / now.size) : undefined;
  };
  /** "36 MB", as phones and stores count: a million bytes each. */
  const size = () => {
    const now = files();
    return now.state === 'checking' ? '' : `${Math.round(now.size / 1e6)} MB`;
  };

  // One button for all of it: focus stays when its label changes. `name` is for screen readers,
  // which may come to the button without the words beside it.
  const action = () => {
    switch (state()) {
      case 'checking':
        return undefined;
      case 'downloading': {
        const name = 'Cancel the voice input download';
        return { label: 'Cancel', name, run: () => app.voice.cancelDownload() };
      }
      case 'ready': {
        if (!props.removable) return undefined;
        return { label: 'Remove', name: 'Remove voice input', run: () => app.voice.remove() };
      }
      case 'failed':
        return { label: 'Try again', name: 'Try again to download voice input', run: download };
      default:
        return { label: 'Download', name: 'Download voice input', run: download };
    }
  };
  let shown = true;
  onCleanup(() => {
    shown = false;
  });
  const download = async () => {
    const ready = await app.voice.download();
    // Where the row stays, it says so itself.
    if (ready && !(shown && props.removable)) showToast({ message: 'Voice input is ready.' });
  };
  const press = onePress(() => void untrack(action)?.run());

  return (
    <div class={styles.models}>
      <Show when={percent() !== undefined} fallback={<span class={styles.size}>{size()}</span>}>
        <span
          class={styles.size}
          role="progressbar"
          aria-label="Voice input download"
          aria-valuenow={percent()}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          {percent()}%
        </span>
      </Show>
      <Show when={action()}>
        {(current) => (
          <Button
            variant="secondary"
            size="small"
            aria-label={current().name}
            disabled={waitsForConnection()}
            onClick={press}
          >
            {current().label}
          </Button>
        )}
      </Show>
    </div>
  );
}

/** Whether there is something to download, and no connection to do it. */
function useWaitsForConnection(): () => boolean {
  const { online, voice } = useApp();
  return () => !online() && ['missing', 'failed'].includes(voice.files().state);
}

/** Why the download cannot start, or did not come: a line of its own below a row that wraps. */
export function VoiceModelsMessage() {
  const { voice } = useApp();
  const waitsForConnection = useWaitsForConnection();
  const failure = () => {
    const now = voice.files();
    return now.state === 'failed' && !waitsForConnection() ? FAILURES[now.reason] : undefined;
  };
  return (
    <Show when={waitsForConnection() ? needsConnection('Downloading') : failure()}>
      {(message) => (
        <p class={[styles.message, failure() && styles.failed]} role="status">
          {message()}
        </p>
      )}
    </Show>
  );
}
