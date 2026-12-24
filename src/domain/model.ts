/**
 * Core vocabulary of the learning model (docs/learning-model.md). Every other domain module
 * builds on these names; the data layer stores them as they are.
 */

export const ITEM_KINDS = ['vocab', 'grammar', 'question'] as const;
/** What the learner captured: a word or phrase, a grammar rule, or a study question. */
export type ItemKind = (typeof ITEM_KINDS)[number];

export const LEVELS = ['recognize', 'master'] as const;
/** Recognize: understand it when you meet it. Master: use it or explain it yourself. */
export type Level = (typeof LEVELS)[number];

export const TEMPLATES = ['recognize', 'recall', 'apply', 'answer'] as const;
/** One reviewable direction of an item; each card has exactly one template. */
export type Template = (typeof TEMPLATES)[number];

export const EXERCISES = ['recognize', 'recall', 'fill-gap', 'use-it', 'apply', 'answer'] as const;
/** What practice shows for a card. It depends on the template and on memory strength (§8). */
export type Exercise = (typeof EXERCISES)[number];

export const ITEM_STATUSES = ['inbox', 'active', 'archived'] as const;

export const CAPTURE_SOURCES = ['text', 'voice', 'share'] as const;
export type CaptureSource = (typeof CAPTURE_SOURCES)[number];

/** The two grades (ADR 0006). Values are the FSRS ratings Again and Good. */
export const Rating = { Forgot: 1, Remembered: 3 } as const;
export type Rating = (typeof Rating)[keyof typeof Rating];

/** Limits shared by validation, the UI and the security rules. */
export const LIMITS = {
  itemText: 2000,
  contextSentence: 1000,
  contextSource: 500,
  /** The reason stored with a failed draft. */
  draftError: 500,
  /** On the learner's list. It goes to the AI with every draft, as the only names to choose. */
  topics: 20,
  topicsPerItem: 10,
  topicName: 40,
  aboutMe: 500,
  translationLanguages: 3,
  /** A question about a card, or a change asked for (Ask the AI). */
  aiRequest: 1000,
} as const;

/** Milliseconds in a day; FSRS counts stability and intervals in days. */
export const DAY_MS = 86_400_000;
