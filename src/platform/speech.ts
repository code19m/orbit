import { type Accessor, createSignal, getOwner, onCleanup } from 'solid-js';
import { type Accent, SPEECH_RATE_RANGE } from '~/domain/settings';

/** The BCP 47 language tag each accent is spoken in (ADR 0012). */
export const ACCENT_LANG: Readonly<Record<Accent, string>> = { us: 'en-US', uk: 'en-GB' };

/** The best sounding first. */
export type VoicesByAccent = Readonly<Record<Accent, readonly SpeechSynthesisVoice[]>>;

/**
 * Voices that Apple's systems list among the real ones and that nobody can learn a word from:
 * jokes, such as bells and a pipe organ, and old robotic ones. Some have their
 * language after the name: "Eddy (English (US))".
 */
const NOT_FOR_LEARNING = new Set(
  `Albert,Bad News,Bahh,Bells,Boing,Bubbles,Cellos,Deranged,Eddy,Flo,Fred,Good News,Grandma,Grandpa,
  Hysterical,Jester,Junior,Kathy,Organ,Pipe Organ,Princess,Ralph,Reed,Rocko,Sandy,Shelley,Superstar,
  Trinoids,Whisper,Wobble,Zarvox`.split(/,\s*/),
);

/** The names say which voices sound the most like a person: "Ava (Premium)", "Zoe (Enhanced)". */
const BEST = [/\b(?:premium|natural)\b/i, /\benhanced\b/i];

/** The parts of `speechSynthesis` that the voice list reads. Tests pass a fake. */
export interface VoiceSource {
  getVoices(): readonly SpeechSynthesisVoice[];
  addEventListener(type: 'voiceschanged', listener: () => void): void;
  removeEventListener(type: 'voiceschanged', listener: () => void): void;
}

/** The parts of `SpeechSynthesisUtterance` that `speak` uses. */
export interface Utterance {
  lang: string;
  rate: number;
  voice: SpeechSynthesisVoice | null;
  addEventListener(type: 'end', listener: () => void): void;
  addEventListener(
    type: 'error',
    listener: (event: { readonly error: SpeechSynthesisErrorCode }) => void,
  ): void;
  removeEventListener(type: 'end', listener: () => void): void;
  removeEventListener(
    type: 'error',
    listener: (event: { readonly error: SpeechSynthesisErrorCode }) => void,
  ): void;
}

/** What `speak` needs from the browser. Tests pass a fake. */
export interface SpeechHost {
  readonly synth: {
    /** True while an utterance plays, or waits in the queue. */
    readonly speaking: boolean;
    readonly pending: boolean;
    getVoices(): readonly SpeechSynthesisVoice[];
    cancel(): void;
    speak(utterance: Utterance): void;
  };
  createUtterance(text: string): Utterance;
}

export interface SpeakOptions {
  readonly accent: Accent;
  /** 1 is normal speed. Clamped to SPEECH_RATE_RANGE, where words stay clear. */
  readonly rate: number;
  /** The voice saved for this accent on this device. If it is gone, a default is chosen. */
  readonly voiceURI?: string | undefined;
}

/** Speech failed for a reason other than being cut off. `reason` is the browser's error code. */
export class SpeechError extends Error {
  override readonly name = 'SpeechError';
  readonly reason: SpeechSynthesisErrorCode;

  constructor(reason: SpeechSynthesisErrorCode) {
    super(`Speech failed: ${reason}`);
    this.reason = reason;
  }
}

/**
 * A `speak` call settles anyway after STALL_BASE_MS plus STALL_MS_PER_CHAR for each character,
 * because a stalled engine may never send `end` (Chrome's remote voices can stall). Speech runs
 * at about 15 characters a second, so even at the slowest rate (0.5) a character takes about
 * 135 ms; 200 ms, plus 10 s for a slow start, never cuts a call short.
 */
const STALL_BASE_MS = 10_000;
const STALL_MS_PER_CHAR = 200;

/**
 * Chrome has been known to garbage-collect an utterance that only the speech queue holds, and
 * then its `end` event never fires. Holding each one here until it settles keeps `speak` from
 * hanging.
 */
const inFlight = new Set<Utterance>();

/** Settles the `speak` call that is playing on each synth, so the next one can end it. */
const playing = new WeakMap<SpeechHost['synth'], () => void>();

export function isSpeechSupported(scope: object = globalThis): boolean {
  return 'speechSynthesis' in scope && 'SpeechSynthesisUtterance' in scope;
}

/**
 * The device's voices for each accent. Chrome loads voices after the page starts and then fires
 * `voiceschanged`, so the lists start empty there and fill in. Lists are empty when the browser
 * has no speech synthesis, so every play button can hide.
 */
export function createVoices(source?: VoiceSource): Accessor<VoicesByAccent> {
  const synth: VoiceSource | undefined =
    source ?? (isSpeechSupported() ? speechSynthesis : undefined);
  if (!synth) return () => ({ us: [], uk: [] });

  const group = (): VoicesByAccent => {
    const all = synth.getVoices();
    return { us: voicesFor(all, 'us'), uk: voicesFor(all, 'uk') };
  };
  const [voices, setVoices] = createSignal(group());
  const update = () => setVoices(group());
  synth.addEventListener('voiceschanged', update);
  if (getOwner()) onCleanup(() => synth.removeEventListener('voiceschanged', update));
  return voices;
}

/**
 * The voice to use for one accent, from a list with the best first: the saved one while the
 * device still has it, else a local voice (it works offline and starts at once), else the first.
 * `undefined` means the device has no voice for this accent, so its play button should hide.
 */
export function chooseVoice(
  voices: readonly SpeechSynthesisVoice[],
  savedURI?: string,
): SpeechSynthesisVoice | undefined {
  const saved = savedURI === undefined ? undefined : voices.find((v) => v.voiceURI === savedURI);
  return saved ?? voices.find((v) => v.localService) ?? voices[0];
}

/**
 * Says `text` in the given accent, cutting off anything already playing. Resolves when speech
 * ends, including when a later `speak` or `stopSpeaking` cuts it off, because that is not a
 * failure, and after a time limit if the browser never reports the end. Rejects with a
 * SpeechError for real failures, and with reason `synthesis-unavailable` when the browser has no
 * speech synthesis. It never throws.
 */
export async function speak(
  text: string,
  options: SpeakOptions,
  host: SpeechHost = browserSpeech(),
): Promise<void> {
  const { synth } = host;
  const utterance = host.createUtterance(text);
  utterance.lang = ACCENT_LANG[options.accent];
  utterance.rate = clampRate(options.rate);
  // With no voice, the browser picks one for `lang`; voices may simply not have loaded yet.
  const voices = voicesFor(synth.getVoices(), options.accent);
  utterance.voice = chooseVoice(voices, options.voiceURI) ?? null;

  return new Promise<void>((resolve, reject) => {
    let stall: ReturnType<typeof setTimeout> | undefined;
    const settle = (error?: SpeechError) => {
      clearTimeout(stall);
      utterance.removeEventListener('end', onEnd);
      utterance.removeEventListener('error', onError);
      inFlight.delete(utterance);
      if (playing.get(synth) === settle) playing.delete(synth);
      if (error) reject(error);
      else resolve();
    };
    const onEnd = () => settle();
    const onError = ({ error }: { readonly error: SpeechSynthesisErrorCode }) =>
      settle(error === 'interrupted' || error === 'canceled' ? undefined : new SpeechError(error));
    utterance.addEventListener('end', onEnd);
    utterance.addEventListener('error', onError);

    // Cuts off what is playing and settles its call.
    stopSpeaking(host);
    playing.set(synth, settle);
    inFlight.add(utterance);
    stall = setTimeout(() => settle(), STALL_BASE_MS + STALL_MS_PER_CHAR * text.length);
    synth.speak(utterance);
  });
}

/**
 * Stops any speech and settles the `speak` call that started it. Firefox's `cancel()` drops a
 * waiting utterance without any event, so the call is settled here rather than left to hang.
 * Cancels only when something plays or waits: iOS Safari can drop an utterance spoken right
 * after a `cancel()` (WebKit bugs 191745, 238189, 211776). Does nothing when the browser has
 * no speech synthesis.
 */
export function stopSpeaking(host?: Pick<SpeechHost, 'synth'>): void {
  let synth = host?.synth;
  if (!synth && isSpeechSupported()) synth = speechSynthesis;
  if (!synth) return;
  playing.get(synth)?.();
  if (synth.speaking || synth.pending) synth.cancel();
}

function browserSpeech(): SpeechHost {
  if (!isSpeechSupported()) throw new SpeechError('synthesis-unavailable');
  return {
    synth: speechSynthesis,
    createUtterance: (text) => new SpeechSynthesisUtterance(text),
  };
}

/**
 * The voices of one accent, the best first. Those that are not for learning count only when the
 * device has no other.
 *
 * Matches `en-GB`, `en_GB`, `EN-gb` and longer tags such as `en-GB-x-rp`, but not plain `en`.
 * Firefox for Android names the language with three letters, as in `eng-GB-f000`.
 */
function voicesFor(
  voices: readonly SpeechSynthesisVoice[],
  accent: Accent,
): readonly SpeechSynthesisVoice[] {
  const want = ACCENT_LANG[accent].toLowerCase();
  const spoken = voices.filter((voice) => {
    const tag = voice.lang
      .replaceAll('_', '-')
      .toLowerCase()
      .replace(/^eng(?=-|$)/, 'en');
    return tag === want || tag.startsWith(`${want}-`);
  });
  const real = spoken.filter(({ name }) => !NOT_FOR_LEARNING.has(name.replace(/ \(.*$/, '')));
  const rank = ({ name }: SpeechSynthesisVoice) => {
    const place = BEST.findIndex((mark) => mark.test(name));
    return place < 0 ? BEST.length : place;
  };
  return (real.length > 0 ? real : spoken).toSorted((a, b) => rank(a) - rank(b));
}

function clampRate(rate: number): number {
  const { min, max } = SPEECH_RATE_RANGE;
  return Number.isFinite(rate) ? Math.min(max, Math.max(min, rate)) : 1;
}
