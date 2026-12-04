import {
  AIError,
  AIErrorCode,
  type GenerateContentResponse,
  GoogleAIBackend,
  getAI,
  getGenerativeModel,
  type Part,
} from 'firebase/ai';
import { type AiClient, AiError, type AiFailure } from './client';
import { createAiClient, type Generate, type RequestPart } from './core';

/**
 * The model for every operation (architecture.md §5): the current Flash-Lite-class model,
 * chosen for cost and speed. Stored with every proposal.
 */
export const AI_MODEL = 'gemini-3.5-flash-lite';

/** A request that has not answered by then is given up, so the UI never waits forever. */
const TIMEOUT_MS = 60_000;

/** Finish reasons that mean the safety filters stopped the answer. */
const BLOCKED = new Set(['SAFETY', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'IMAGE_SAFETY']);

function blocked(response: GenerateContentResponse | undefined): boolean {
  const reason = response?.candidates?.[0]?.finishReason;
  return (
    Boolean(response?.promptFeedback?.blockReason) || (reason !== undefined && BLOCKED.has(reason))
  );
}

/** Maps an HTTP status from Firebase AI Logic to a reason the UI can explain. */
function forStatus(status: number | undefined): AiFailure {
  if (status === undefined) return 'network';
  if (status === 429) return 'quota';
  if (status >= 500) return 'unavailable';
  return 'failed';
}

/** Turns an error from `firebase/ai` into an AiError. A cancelled request stays an AbortError. */
export function toAiError(error: unknown, signal?: AbortSignal): unknown {
  if (signal?.aborted) return error;
  if (error instanceof AIError) {
    switch (error.code) {
      case AIErrorCode.FETCH_ERROR:
        return new AiError(forStatus(error.customErrorData?.status), { cause: error });
      case AIErrorCode.RESPONSE_ERROR:
        return new AiError(
          blocked(error.customErrorData?.response) ? 'blocked' : 'invalid-output',
          {
            cause: error,
          },
        );
      // The SDK wraps a fetch that never reached the server (offline, DNS) as a plain error,
      // with a message like "AI: Error fetching from <url>: Failed to fetch (AI/error)".
      case AIErrorCode.ERROR:
        return new AiError(error.message.includes('Error fetching from') ? 'network' : 'failed', {
          cause: error,
        });
      default:
        return new AiError('failed', { cause: error });
    }
  }
  // The SDK's own timeout aborts the request.
  if (error instanceof Error && error.name === 'AbortError') {
    return new AiError('unavailable', { cause: error });
  }
  return new AiError('failed', { cause: error });
}

const toPart = (part: RequestPart): Part =>
  'text' in part
    ? { type: 'text', text: part.text }
    : { type: 'inlineData', inlineData: part.inlineData };

/**
 * The real client: Gemini through Firebase AI Logic, on the default Firebase app that `data/`
 * started (with App Check). Limited-use App Check tokens protect against replayed requests.
 */
export function createGeminiClient(model: string = AI_MODEL): AiClient {
  const ai = getAI(undefined, {
    backend: new GoogleAIBackend(),
    useLimitedUseAppCheckTokens: true,
  });
  const generate: Generate = async ({ system, parts, schema, signal }) => {
    const generative = getGenerativeModel(
      ai,
      {
        model,
        systemInstruction: system,
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema },
      },
      { timeout: TIMEOUT_MS },
    );
    try {
      const result = await generative.generateContent(
        { contents: [{ role: 'user', parts: parts.map(toPart) }] },
        signal ? { signal } : undefined,
      );
      return result.response.text();
    } catch (error) {
      throw toAiError(error, signal);
    }
  };
  return createAiClient(generate, model);
}
