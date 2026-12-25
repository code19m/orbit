import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';
import type { LanguageCode } from '~/domain/content';
import { type FieldText, insertHeard, type Writing } from '~/domain/voice';
import {
  type Heard,
  ListenError,
  type ListenFailure,
  type Listening,
  stopSpeaking,
  type VoiceInput,
} from '~/platform';

/**
 * Voice input for one text field (screens.md §1, Voice): the words come into the field as they
 * are spoken, for the learner to check. Nothing is saved here.
 */
export type VoiceState =
  | { readonly status: 'idle' }
  /** This device does not have the speech models: the field offers the download. */
  | { readonly status: 'offered' }
  /** The browser asks for the microphone, or this device looks for the models. */
  | { readonly status: 'starting' }
  | { readonly status: 'listening' }
  /** The microphone is off, and the last words are being worked out. */
  | { readonly status: 'finishing' }
  | { readonly status: 'failed'; readonly message: string };

export const VOICE_MESSAGES: Readonly<Record<ListenFailure | 'nothing', string>> = {
  denied: 'Orbit cannot use the microphone. Allow it in your browser settings.',
  'no-microphone': 'No microphone was found.',
  busy: 'The microphone is not available. Another app may be using it.',
  silent: 'The microphone gives no sound. Check that it is on.',
  engine: 'Could not listen. Try again.',
  failed: 'Could not listen. Try again.',
  nothing: 'Nothing was heard. Try again a little closer to the microphone.',
};

/** Seconds of quiet that end what the learner says. In a longer text they stop to think. */
const QUIET_S: Readonly<Record<Writing, number>> = {
  phrase: 1.5,
  name: 1.5,
  entry: 2.5,
  entries: 2.5,
  text: 5,
};
/** Seconds of quiet to wait for the first word. */
const NOBODY_S = 8;
/** The longest that the microphone stays on, in seconds. */
const LONGEST_S = 5 * 60;
/** The same where the words come at the end: all of it is heard then, once in each language. */
const LONGEST_UNSEEN_S = 60;

const IDLE: VoiceState = { status: 'idle' };

export interface VoiceOptions {
  readonly voice: VoiceInput;
  /** What may be spoken into this field. */
  readonly languages: () => readonly LanguageCode[];
  readonly writes: () => Writing;
  /** The most characters the field takes. */
  readonly max: () => number | undefined;
  /** The field cannot be changed, as while it is being saved: then nothing listens for it. */
  readonly disabled: () => boolean;
  /** The field's text, and where in it the words go. */
  readonly field: () => { readonly value: string; readonly start: number; readonly end: number };
  /** Puts this into the field, many times while the learner speaks. */
  readonly onWrite: (text: FieldText) => void;
  /** It is over, with or without words. The field was not disabled. */
  readonly onEnd: () => void;
}

export interface Voice {
  readonly state: Accessor<VoiceState>;
  /** How loud it is, from 0 to 1. */
  readonly level: Accessor<number>;
  /** The microphone button: starts, or finishes. */
  toggle(): void;
  /** Stops listening and keeps what was said. */
  finish(): void;
  /** Stops listening, and takes back what was said. */
  undo(): void;
  /** Tells what the field holds now. A change that is not from here ends the listening. */
  changed(value: string): void;
}

export function createVoice(options: VoiceOptions): Voice {
  const [stage, setStage] = createSignal<VoiceState>(IDLE);
  const [level, setLevel] = createSignal(0);
  // The logic reads this copy: a signal read returns the old value until the next flush, so
  // two quick taps would both see "idle".
  let current: VoiceState = IDLE;
  const setState = (next: VoiceState) => {
    current = next;
    setStage(next);
  };
  const state = createMemo((): VoiceState => (options.disabled() ? IDLE : stage()));

  let going: { readonly listening: Listening; readonly restore: () => void } | undefined;
  /** What the field holds, as far as this knows: what it had at the start, or got from here. */
  let held: string | undefined;
  /** Set while this waits for the models: to know whether they are here, or to have them. */
  let waiting: object | undefined;

  const cancel = () => {
    going?.listening.cancel();
    going = undefined;
    waiting = undefined;
  };
  const rest = () => {
    cancel();
    setLevel(0);
    setState(IDLE);
  };
  /** Ends the listening, and says why nothing came of it, if something went wrong. */
  const conclude = (message?: string) => {
    rest();
    if (message !== undefined) setState({ status: 'failed', message });
    options.onEnd();
  };
  const finish = () => {
    if (current.status !== 'listening') return;
    setState({ status: 'finishing' });
    setLevel(0);
    going?.listening.finish();
  };

  function start(): void {
    // Orbit's own voice would be heard too.
    stopSpeaking();
    const { value, start, end } = options.field();
    const place = {
      before: value.slice(0, start),
      after: value.slice(end),
      selected: value.slice(start, end),
    };
    const writes = options.writes();
    const max = options.max();
    held = value;
    const write = (text: FieldText) => {
      if (text.value === held) return;
      held = text.value;
      options.onWrite(text);
    };
    const restore = () => write({ value, caret: end });
    /** Returns whether there were words in it. */
    const put = ({ text, ear }: Heard): boolean => {
      const next = insertHeard(text, ear, writes, place, max);
      if (next) write(next);
      else restore();
      return next !== null;
    };

    let longest = LONGEST_S;
    setState({ status: 'starting' });
    const listening = options.voice.listen({
      languages: options.languages(),
      onStart() {
        // They may have left while the browser asked for the microphone.
        if (document.visibilityState === 'hidden') conclude();
        else setState({ status: 'listening' });
      },
      onHearing({ text, ear, quiet, seconds }) {
        // After a cough the learner has yet to begin. Without a text so far, any sound may be words.
        const begun = text === null ? quiet !== null : put({ text, ear });
        if ((quiet ?? seconds) > (begun ? QUIET_S[writes] : NOBODY_S)) finish();
        if (text === null) longest = LONGEST_UNSEEN_S;
      },
      onLevel(loud, seconds) {
        setLevel(loud);
        if (seconds > longest) finish();
      },
    });
    const mine = { listening, restore };
    going = mine;
    listening.done.then(
      (heard) => {
        if (going !== mine) return;
        // When it was not ended here, nothing went wrong: another field's microphone was pressed.
        const fine = put(heard) || current.status !== 'finishing';
        conclude(fine ? undefined : VOICE_MESSAGES.nothing);
      },
      (error: unknown) => {
        if (going !== mine) return;
        const reason = error instanceof ListenError ? error.reason : 'failed';
        // The words stay when the engine breaks. Otherwise there were none, or only a guess.
        if (reason === 'engine' || reason === 'failed') console.error(error);
        else restore();
        conclude(VOICE_MESSAGES[reason]);
      },
    );
  }

  /** Goes on with `next` after this, unless something else happens here first. */
  const after = (settled: Promise<void>, next: () => void) => {
    const mine = {};
    waiting = mine;
    void settled.then(() => {
      if (waiting !== mine) return;
      waiting = undefined;
      next();
    });
  };
  /** Listens, or offers the models that this device does not have. */
  const begin = () => {
    const { state: models } = untrack(options.voice.files);
    if (models === 'ready') {
      start();
    } else if (models === 'checking') {
      held = options.field().value;
      setState({ status: 'starting' });
      after(options.voice.whenChecked(), begin);
    } else {
      setState({ status: 'offered' });
      after(options.voice.whenReady(), rest);
    }
  };

  createEffect(options.disabled, (disabled) => {
    if (disabled) rest();
  });
  // A phone turns the microphone off for an app that is not on the screen.
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') finish();
  };
  document.addEventListener('visibilitychange', onVisibility);
  onCleanup(() => {
    document.removeEventListener('visibilitychange', onVisibility);
    cancel();
  });

  return {
    state,
    level,
    finish,
    toggle() {
      const { status } = current;
      if (status === 'listening') finish();
      else if (status === 'starting' || status === 'offered') rest();
      else if (status !== 'finishing') begin();
    },
    undo() {
      if (!going && !waiting) return;
      going?.restore();
      conclude();
    },
    changed(value) {
      const { status } = current;
      if (value !== held && status !== 'idle' && status !== 'offered') rest();
    },
  };
}
