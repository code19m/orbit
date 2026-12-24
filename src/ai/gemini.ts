import {
  type AI,
  AIError,
  AIErrorCode,
  type Content,
  FinishReason,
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

/**
 * Finish reasons that will not change on a retry: the safety filters stopped the answer, or the
 * model does not support the language.
 */
const BLOCKED = new Set<string>([
  FinishReason.SAFETY,
  FinishReason.BLOCKLIST,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.SPII,
  FinishReason.IMAGE_SAFETY,
  FinishReason.LANGUAGE,
]);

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
      // with a message like "AI: Error fetching from <url>: Failed to fetch (AI/error)". An App
      // Check failure is wrapped the same way, with App Check's message in it; only its own
      // network error means the connection.
      case AIErrorCode.ERROR: {
        const appCheck = /app-?check/i.test(error.message);
        const network =
          error.message.includes('Error fetching from') &&
          (!appCheck || error.message.includes('fetch-network-error'));
        return new AiError(network ? 'network' : 'failed', { cause: error });
      }
      default:
        return new AiError('failed', { cause: error });
    }
  }
  // The request took too long (inTime).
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
 * Runs a request until it answers, is cancelled or takes too long. The SDK can do that too, but
 * only for the call to Gemini: before it, the request waits for an App Check token, which may
 * never come, and that wait hears neither the SDK's time limit nor a cancel.
 */
async function inTime<T>(
  request: (signal: AbortSignal) => Promise<T>,
  cancel: AbortSignal | undefined,
): Promise<T> {
  const controller = new AbortController();
  const { signal } = controller;
  const stopped = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  });
  // Without a reason, so that both read as a plain AbortError.
  const stop = () => controller.abort();
  const timer = setTimeout(stop, TIMEOUT_MS);
  if (cancel?.aborted) stop();
  cancel?.addEventListener('abort', stop);
  try {
    return await Promise.race([request(signal), stopped]);
  } finally {
    clearTimeout(timer);
    cancel?.removeEventListener('abort', stop);
  }
}

/**
 * The real client: Gemini through Firebase AI Logic, on the default Firebase app that `data/`
 * started. The AI service reads App Check once, when it is created, so it is created on the
 * first request, after sign-in, when `data/` has started App Check.
 */
export function createGeminiClient(model: string = AI_MODEL): AiClient {
  let ai: AI | undefined;
  const generate: Generate = async ({ system, parts, schema, signal }) => {
    try {
      // Limited-use tokens (ADR 0005): each request gets a fresh token, which App Check's
      // replay protection then accepts only once.
      ai ??= getAI(undefined, {
        backend: new GoogleAIBackend(),
        useLimitedUseAppCheckTokens: true,
      });
      const generative = getGenerativeModel(ai, {
        model,
        systemInstruction: system,
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema },
      });
      const contents: Content[] = [{ role: 'user', parts: parts.map(toPart) }];
      const ask = (limit: AbortSignal) =>
        generative.generateContent({ contents }, { signal: limit });
      return (await inTime(ask, signal)).response.text();
    } catch (error) {
      throw toAiError(error, signal);
    }
  };
  return createAiClient(generate, model);
}
