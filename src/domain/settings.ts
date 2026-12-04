import * as v from 'valibot';
import { LanguageCodeSchema } from './content';
import { LIMITS } from './model';

/**
 * Learner settings (architecture.md §3). Stored on the user document; every field falls back
 * to its default, so a missing or damaged field never blocks the app.
 */

export const SESSION_MINUTES = [5, 10, 20] as const;
export const NEW_CARD_LIMITS = [0, 5, 10, 20] as const;

/** Lowest and highest memory target the scheduler accepts from Settings. */
export const RETENTION_RANGE = { min: 0.7, max: 0.97 } as const;

/** The two English accents Orbit pronounces (ADR 0012). */
export const ACCENTS = ['us', 'uk'] as const;
export type Accent = (typeof ACCENTS)[number];

/** Slowest and fastest speech rate, where 1 is normal speed. Outside it, words stop being clear. */
export const SPEECH_RATE_RANGE = { min: 0.5, max: 1.5 } as const;

const retention = (fallback: number) =>
  v.fallback(
    v.pipe(v.number(), v.minValue(RETENTION_RANGE.min), v.maxValue(RETENTION_RANGE.max)),
    fallback,
  );

const SettingsSchema = v.object({
  /** Ordered; the first language is shown first on cards. */
  translationLanguages: v.fallback(
    v.pipe(
      v.array(LanguageCodeSchema),
      v.maxLength(LIMITS.translationLanguages),
      v.check((codes) => new Set(codes).size === codes.length),
    ),
    () => ['uz', 'ru'],
  ),
  /** A few lines about the learner, used to personalise examples. */
  aboutMe: v.fallback(v.pipe(v.string(), v.maxLength(LIMITS.aboutMe)), ''),
  /** Desired retention per level (learning-model.md §4). */
  retention: v.fallback(v.object({ recognize: retention(0.85), master: retention(0.92) }), () => ({
    recognize: 0.85,
    master: 0.92,
  })),
  session: v.fallback(
    v.object({
      minutes: v.fallback(v.picklist(SESSION_MINUTES), 10),
      newCards: v.fallback(v.picklist(NEW_CARD_LIMITS), 10),
    }),
    () => ({ minutes: 10 as const, newCards: 10 as const }),
  ),
  accent: v.fallback(v.picklist(ACCENTS), 'us'),
  speechRate: v.fallback(
    v.pipe(v.number(), v.minValue(SPEECH_RATE_RANGE.min), v.maxValue(SPEECH_RATE_RANGE.max)),
    1,
  ),
  theme: v.fallback(v.picklist(['system', 'light', 'dark']), 'system'),
});

export type Settings = v.InferOutput<typeof SettingsSchema>;

/** Reads settings from stored data, using the default for anything missing or invalid. */
export function parseSettings(input: unknown): Settings {
  return v.parse(SettingsSchema, typeof input === 'object' && input !== null ? input : {});
}

export const DEFAULT_SETTINGS: Readonly<Settings> = parseSettings({});
