import type * as v from 'valibot';
import {
  AnswerSchema,
  type Proposal,
  ProposalSchema,
  parseOrNull,
  SentenceCheckSchema,
} from '~/domain/content';
import type { ItemKind } from '~/domain/model';
import { type AiClient, AiError, type CallOptions } from './client';
import { ANSWER_JSON_SCHEMA, proposalJsonSchema, SENTENCE_CHECK_JSON_SCHEMA } from './json-schemas';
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
} from './prompts';

/** One structured-output call to a model. */
export interface GenerateRequest {
  system: string;
  prompt: string;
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

/** The model answers `{ kind, [kind]: content, level, … }`; the domain wants `content`. */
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
    ...(kind === 'question' ? { topics: answer.topics, split: answer.split } : {}),
  });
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
        prompt: draftPrompt(request),
        schema: proposalJsonSchema(request.kind, request.languages, request.topics),
        signal: options?.signal,
      });
      return toProposal(parseJson(text), request.kind);
    },

    async refine(request, options) {
      const kind = request.proposal.kind;
      const text = await generate({
        system: REFINE_SYSTEM,
        prompt: refinePrompt(request),
        schema: proposalJsonSchema(kind, request.languages),
        signal: options?.signal,
      });
      return toProposal(parseJson(text), kind);
    },

    async ask(request, options) {
      const result = await call(
        AnswerSchema,
        { system: ASK_SYSTEM, prompt: askPrompt(request), schema: ANSWER_JSON_SCHEMA },
        options,
      );
      return result.answer;
    },

    checkSentence: (request, options) =>
      call(
        SentenceCheckSchema,
        {
          system: CHECK_SYSTEM,
          prompt: checkPrompt(request),
          schema: SENTENCE_CHECK_JSON_SCHEMA,
        },
        options,
      ),
  };
}
