import { type Accessor, createSignal, getOwner, onCleanup } from 'solid-js';

/** The two English accents Orbit pronounces (ADR 0012). */
export type Accent = 'us' | 'uk';

/** The BCP 47 language tag each accent is spoken in. */
export const ACCENT_LANG: Readonly<Record<Accent, string>> = { us: 'en-US', uk: 'en-GB' };

export type VoicesByAccent = Readonly<Record<Accent, readonly SpeechSynthesisVoice[]>>;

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
}

/** What `speak` needs from the browser. Tests pass a fake. */
export interface SpeechHost {
  readonly synth: {
    getVoices(): readonly SpeechSynthesisVoice[];
    cancel(): void;
    speak(utterance: Utterance): void;
  };
  createUtterance(text: string): Utterance;
}

export interface SpeakOptions {
  readonly accent: Accent;
  /** 1 is normal speed. Clamped to 0.5–1.5, the range where words stay clear. */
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

const MIN_RATE = 0.5;
const MAX_RATE = 1.5;

/**
 * Chrome has been known to garbage-collect an utterance that only the speech queue holds, and
 * then its `end` event never fires. Holding each one here until it settles keeps `speak` from
 * hanging.
 */
const inFlight = new Set<Utterance>();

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
 * The voice to use for one accent: the saved one while the device still has it, else a local
 * voice (it works offline and starts at once), else the first. `undefined` means the device has no
 * voice for this accent, so its play button should hide.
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
 * ends, including when a later `speak` or `cancel` cuts it off, because that is not a failure.
 * Rejects with a SpeechError for real failures.
 */
export function speak(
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
    utterance.addEventListener('end', () => {
      inFlight.delete(utterance);
      resolve();
    });
    utterance.addEventListener('error', ({ error }) => {
      inFlight.delete(utterance);
      if (error === 'interrupted' || error === 'canceled') resolve();
      else reject(new SpeechError(error));
    });
    synth.cancel();
    inFlight.add(utterance);
    synth.speak(utterance);
  });
}

function browserSpeech(): SpeechHost {
  return {
    synth: speechSynthesis,
    createUtterance: (text) => new SpeechSynthesisUtterance(text),
  };
}

/** Matches `en-GB`, `en_GB`, `EN-gb` and longer tags such as `en-GB-x-rp`, but not plain `en`. */
function voicesFor(
  voices: readonly SpeechSynthesisVoice[],
  accent: Accent,
): readonly SpeechSynthesisVoice[] {
  const want = ACCENT_LANG[accent].toLowerCase();
  return voices.filter((voice) => {
    const tag = voice.lang.replaceAll('_', '-').toLowerCase();
    return tag === want || tag.startsWith(`${want}-`);
  });
}

function clampRate(rate: number): number {
  return Number.isFinite(rate) ? Math.min(MAX_RATE, Math.max(MIN_RATE, rate)) : 1;
}
