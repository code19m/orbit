import type * as v from 'valibot';
import {
  AnswerSchema,
  type Proposal,
  ProposalSchema,
  parseOrNull,
  SentenceCheckSchema,
  TranscriptSchema,
} from '~/domain/content';
import type { ItemKind } from '~/domain/model';
import { type AiClient, AiError, type CallOptions } from './client';
import {
  ANSWER_JSON_SCHEMA,
  proposalJsonSchema,
  SENTENCE_CHECK_JSON_SCHEMA,
  TRANSCRIPT_JSON_SCHEMA,
} from './json-schemas';
import {
  ASK_SYSTEM,
  askPrompt,
  CHECK_SYSTEM,
  checkPrompt,
  DRAFT_SYSTEM,
  draftPrompt,
  PROMPT_VERSION,
  REFINE_SYSTEM,
  refinePrompt,
  TRANSCRIBE_SYSTEM,
  transcribePrompt,
} from './prompts';

/** One part of a request: text, or inline data such as an audio clip in base64. */
export type RequestPart = { text: string } | { inlineData: { mimeType: string; data: string } };

/** One structured-output call to a model. */
export interface GenerateRequest {
  system: string;
  parts: RequestPart[];
  /** The JSON Schema the answer must follow. */
  schema: Record<string, unknown>;
  signal?: AbortSignal | undefined;
}

/**
 * Sends one request and returns the model's JSON text. Throws AiError for transport and safety
 * failures; the client turns everything else into results or `invalid-output`.
 */
export type Generate = (request: GenerateRequest) => Promise<string>;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new AiError('invalid-output', { cause: error });
  }
}

function validated<T extends v.GenericSchema>(schema: T, json: unknown): v.InferOutput<T> {
  const result = parseOrNull(schema, json);
  if (result === null) throw new AiError('invalid-output');
  return result;
}

/** The model answers `{ kind, [kind]: content, level, topics, split }`; the domain wants `content`. */
function toProposal(json: unknown, expected: ItemKind | null): Proposal {
  const answer = (json ?? {}) as Record<string, unknown>;
  const kind = answer.kind;
  if (typeof kind !== 'string' || (expected !== null && kind !== expected)) {
    throw new AiError('invalid-output');
  }
  return validated(ProposalSchema, {
    kind,
    content: answer[kind],
    level: answer.level,
    topics: answer.topics,
    ...(kind === 'question' ? { split: answer.split } : {}),
  });
}

/**
 * The audio type to send. Parameters such as `;codecs=opus` are dropped. MP4 clips (Safari
 * before 18.4) are sent as `audio/m4a`, the one name for that format that both the Firebase AI
 * Logic and the Gemini API lists accept; `audio/aac` would mean a raw AAC stream.
 */
export function audioType(mimeType: string): string {
  const base = (mimeType.split(';')[0] ?? '').trim().toLowerCase();
  if (base === 'audio/mp4' || base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/m4a';
  return base || 'audio/webm';
}

/** Builds the AI client on top of one `generate` function: prompts, schemas and validation. */
export function createAiClient(generate: Generate, model: string): AiClient {
  const call = async <T extends v.GenericSchema>(
    schema: T,
    request: Omit<GenerateRequest, 'signal'>,
    options: CallOptions | undefined,
  ) => validated(schema, parseJson(await generate({ ...request, signal: options?.signal })));

  return {
    model,
    promptVersion: PROMPT_VERSION,

    async draft(request, options) {
      const text = await generate({
        system: DRAFT_SYSTEM,
        parts: [{ text: draftPrompt(request) }],
        schema: proposalJsonSchema(request.kind, request.languages),
        signal: options?.signal,
      });
      return toProposal(parseJson(text), request.kind);
    },

    async refine(request, options) {
      const kind = request.proposal.kind;
      const text = await generate({
        system: REFINE_SYSTEM,
        parts: [{ text: refinePrompt(request) }],
        schema: proposalJsonSchema(kind, request.languages),
        signal: options?.signal,
      });
      return toProposal(parseJson(text), kind);
    },

    async ask(request, options) {
      const result = await call(
        AnswerSchema,
        { system: ASK_SYSTEM, parts: [{ text: askPrompt(request) }], schema: ANSWER_JSON_SCHEMA },
        options,
      );
      return result.answer;
    },

    checkSentence: (request, options) =>
      call(
        SentenceCheckSchema,
        {
          system: CHECK_SYSTEM,
          parts: [{ text: checkPrompt(request) }],
          schema: SENTENCE_CHECK_JSON_SCHEMA,
        },
        options,
      ),

    async transcribe(request, options) {
      const result = await call(
        TranscriptSchema,
        {
          system: TRANSCRIBE_SYSTEM,
          parts: [
            { inlineData: { mimeType: audioType(request.mimeType), data: request.audio } },
            { text: transcribePrompt(request.languages) },
          ],
          schema: TRANSCRIPT_JSON_SCHEMA,
        },
        options,
      );
      return result.text;
    },
  };
}
