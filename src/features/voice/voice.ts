import { type Accessor, createSignal, onCleanup } from 'solid-js';
import { aiMessage } from '~/features/common';
import { type Clip, type Recording, RecordingError, startRecording } from '~/platform';

/**
 * Voice input for a text field (screens.md §1, Voice): record, write down what was said, and
 * hand the text over for the learner to check. Nothing is saved here.
 */
export type VoiceState =
  | { status: 'idle' }
  | { status: 'starting' }
  | { status: 'recording'; elapsedMs: number }
  | { status: 'transcribing' }
  /** `clip` is kept when sending it failed, so Retry sends it again (architecture.md §8). */
  | { status: 'failed'; message: string; clip: Clip | null };

export const VOICE_MESSAGES = {
  denied: 'Orbit cannot use the microphone. Allow it in your browser settings.',
  'no-microphone': 'No microphone was found.',
  failed: 'Could not record. Try again.',
  nothing: 'Nothing was heard. Try again a little closer to the microphone.',
} as const;

export interface VoiceOptions {
  /** Writes down the clip; empty when nothing was heard. */
  transcribe: (clip: Clip, signal: AbortSignal) => Promise<string>;
  /** Receives the words, trimmed and never empty. */
  onText: (text: string) => void;
  record?: typeof startRecording;
}

export interface Voice {
  state: Accessor<VoiceState>;
  /** Starts recording, or stops it and writes it down. Ignored while starting or writing. */
  toggle: () => void;
  /** Sends the kept clip again after a failed transcription. */
  retry: () => void;
}

export function createVoice(options: VoiceOptions): Voice {
  const record = options.record ?? startRecording;
  const [state, setSignal] = createSignal<VoiceState>({ status: 'idle' });
  // The logic reads this copy: a signal read returns the old value until the next flush, so
  // two quick taps would both see "idle".
  let current: VoiceState = { status: 'idle' };
  const setState = (next: VoiceState) => {
    current = next;
    setSignal(next);
  };
  let controller = new AbortController();
  let recording: Recording | undefined;

  onCleanup(() => {
    controller.abort();
    recording?.cancel();
  });

  async function send(clip: Clip): Promise<void> {
    const { signal } = controller;
    if (clip.blob.size === 0) {
      setState({ status: 'failed', message: VOICE_MESSAGES.nothing, clip: null });
      return;
    }
    setState({ status: 'transcribing' });
    try {
      const text = (await options.transcribe(clip, signal)).trim();
      if (signal.aborted) return;
      if (text === '') {
        setState({ status: 'failed', message: VOICE_MESSAGES.nothing, clip: null });
        return;
      }
      setState({ status: 'idle' });
      options.onText(text);
    } catch (error) {
      if (!signal.aborted) setState({ status: 'failed', message: aiMessage(error), clip });
    }
  }

  async function start(): Promise<void> {
    controller = new AbortController();
    setState({ status: 'starting' });
    let clip: Clip;
    try {
      recording = await record({
        signal: controller.signal,
        onTick: (elapsedMs) => {
          if (current.status === 'recording') setState({ status: 'recording', elapsedMs });
        },
      });
      setState({ status: 'recording', elapsedMs: 0 });
      clip = await recording.done;
    } catch (error) {
      const reason = error instanceof RecordingError ? error.reason : 'failed';
      setState(
        reason === 'canceled'
          ? { status: 'idle' }
          : { status: 'failed', message: VOICE_MESSAGES[reason], clip: null },
      );
      return;
    } finally {
      recording = undefined;
    }
    await send(clip);
  }

  return {
    state,
    toggle() {
      const { status } = current;
      if (status === 'recording') void recording?.stop().catch(() => {});
      else if (status === 'idle' || status === 'failed') void start();
    },
    retry() {
      if (current.status === 'failed' && current.clip) void send(current.clip);
    },
  };
}

/** "0:07", "1:00": the time recorded so far. */
export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * Puts `text` where the caret is (or in place of the selection), with a space on either side
 * when the neighbouring text needs one. Returns the new value and the caret after the text.
 */
export function insertText(
  value: string,
  text: string,
  selection: { start: number; end: number } | null,
): { value: string; caret: number } {
  const start = Math.min(selection?.start ?? value.length, value.length);
  const end = Math.max(start, Math.min(selection?.end ?? start, value.length));
  const before = value.slice(0, start);
  const after = value.slice(end);
  const lead = before !== '' && !/\s$/.test(before) ? ' ' : '';
  const trail = after !== '' && !/^\s/.test(after) ? ' ' : '';
  const inserted = `${before}${lead}${text}${trail}`;
  return { value: inserted + after, caret: inserted.length - trail.length };
}
