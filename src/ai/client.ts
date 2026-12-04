import type { Content, LanguageCode, Proposal, SentenceCheck } from '~/domain/content';
import type { ItemKind } from '~/domain/model';

/**
 * What the app asks the AI (architecture.md §5). Features depend on this interface only, so
 * tests and end-to-end runs use the deterministic fake (`fake.ts`) instead of Gemini.
 */

/** The learner's preferences that shape every answer. */
export interface Learner {
  /** Ordered translation languages, 0–3. */
  languages: readonly LanguageCode[];
  /** A few lines about the learner, used to make examples personal. */
  aboutMe: string;
}

export interface DraftRequest extends Learner {
  text: string;
  context?: { sentence?: string | undefined; source?: string | undefined } | undefined;
  /** The learner's choice of kind; null lets the AI decide. */
  kind: ItemKind | null;
  /** Names of the learner's topics, so the AI reuses them. */
  topics: readonly string[];
}

export interface RefineRequest extends Learner {
  proposal: Proposal;
  /** What the learner wants changed, in their words. */
  request: string;
  topics: readonly string[];
}

export interface AskRequest {
  kind: ItemKind;
  content: Content;
  question: string;
}

export interface CheckRequest {
  term: string;
  /** The meaning being practised. */
  definition: string;
  sentence: string;
}

export interface TranscribeRequest {
  /** Base64 audio, without a `data:` prefix. */
  audio: string;
  mimeType: string;
  /** The languages the learner may speak besides English. */
  languages: readonly LanguageCode[];
}

/** Options for one call. */
export interface CallOptions {
  signal?: AbortSignal | undefined;
}

export interface AiClient {
  /** The model id, stored with every proposal. */
  readonly model: string;
  /** The prompt version, stored with every proposal. */
  readonly promptVersion: number;
  draft(request: DraftRequest, options?: CallOptions): Promise<Proposal>;
  refine(request: RefineRequest, options?: CallOptions): Promise<Proposal>;
  ask(request: AskRequest, options?: CallOptions): Promise<string>;
  checkSentence(request: CheckRequest, options?: CallOptions): Promise<SentenceCheck>;
  /** The words spoken in the clip; empty when nothing was heard. */
  transcribe(request: TranscribeRequest, options?: CallOptions): Promise<string>;
}

/**
 * Why an AI call failed, so the UI can say what to do:
 * - `quota`: the free tier's limit for now; wait a minute.
 * - `network`: no connection or the request did not reach Google.
 * - `unavailable`: the model is overloaded or down; try again later.
 * - `blocked`: the safety filters refused the text.
 * - `invalid-output`: the answer did not match the expected shape.
 * - `failed`: anything else, including a project that is not set up.
 */
export const AI_FAILURES = [
  'quota',
  'network',
  'unavailable',
  'blocked',
  'invalid-output',
  'failed',
] as const;
export type AiFailure = (typeof AI_FAILURES)[number];

export class AiError extends Error {
  override readonly name = 'AiError';

  constructor(
    readonly reason: AiFailure,
    options?: { cause?: unknown },
  ) {
    super(`AI request failed: ${reason}`, options);
  }
}
