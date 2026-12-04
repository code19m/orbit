import { type Accessor, createSignal, getOwner, onCleanup } from 'solid-js';
import type { Accent } from '~/domain/settings';

/** Every Orbit key in local storage starts with this. Bump the version when a stored shape changes. */
export const PREFS_PREFIX = 'orbit:v1:';

const VOICES_KEY = `${PREFS_PREFIX}voices`;

/** The `voiceURI` chosen for each accent on this device. `undefined` means the default voice. */
export type VoiceChoices = Readonly<Record<Accent, string | undefined>>;

export interface DevicePrefs {
  readonly voices: Accessor<VoiceChoices>;
  /** Saves the voice for an accent. `undefined` goes back to the default voice. */
  setVoice(accent: Accent, voiceURI: string | undefined): void;
}

/** The parts of `window` that preferences use. Tests pass a fake. */
export interface PrefsWindow {
  readonly localStorage: Pick<Storage, 'getItem' | 'setItem'>;
  addEventListener(
    type: 'storage',
    listener: (event: { readonly key: string | null }) => void,
  ): void;
  removeEventListener(
    type: 'storage',
    listener: (event: { readonly key: string | null }) => void,
  ): void;
}

const NO_CHOICES: VoiceChoices = { us: undefined, uk: undefined };

/**
 * Preferences that belong to this device, not the account: voices differ between devices
 * (architecture §3), so they live in local storage, not Firestore.
 *
 * Storage can be disabled, full or hold bad data; reads then fall back to defaults and a failed
 * write keeps the choice for this session. Changes from other tabs arrive through the `storage`
 * event. Two instances in the same tab do not see each other's writes, so `app/` creates one and
 * shares it through context.
 */
export function createDevicePrefs(win: PrefsWindow = window): DevicePrefs {
  let current = readVoices(win);
  const [voices, setVoices] = createSignal(current);

  const onStorage = ({ key }: { readonly key: string | null }) => {
    // A null key means another tab cleared all of storage.
    if (key !== VOICES_KEY && key !== null) return;
    current = readVoices(win);
    setVoices(current);
  };
  win.addEventListener('storage', onStorage);
  if (getOwner()) onCleanup(() => win.removeEventListener('storage', onStorage));

  return {
    voices,
    setVoice(accent, voiceURI) {
      // `current` rather than voices(): a signal read returns the old value until the next flush.
      current = { ...current, [accent]: voiceURI };
      setVoices(current);
      try {
        win.localStorage.setItem(VOICES_KEY, JSON.stringify(current));
      } catch {
        // Storage is full or disabled: the choice still holds until the page closes.
      }
    },
  };
}

function readVoices(win: PrefsWindow): VoiceChoices {
  try {
    const raw = win.localStorage.getItem(VOICES_KEY);
    return raw === null ? NO_CHOICES : parseVoices(JSON.parse(raw));
  } catch {
    // The localStorage getter itself throws when storage is disabled; JSON.parse throws on bad data.
    return NO_CHOICES;
  }
}

function parseVoices(value: unknown): VoiceChoices {
  if (typeof value !== 'object' || value === null) return NO_CHOICES;
  const pick = (accent: Accent): string | undefined => {
    const uri: unknown = Reflect.get(value, accent);
    return typeof uri === 'string' && uri !== '' ? uri : undefined;
  };
  return { us: pick('us'), uk: pick('uk') };
}
