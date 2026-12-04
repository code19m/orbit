import { AIError, AIErrorCode, type GenerateContentResponse } from 'firebase/ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiError, type AskRequest } from './client';
import { AI_MODEL, createGeminiClient, toAiError } from './gemini';
import { ANSWER_JSON_SCHEMA } from './json-schemas';
import { ASK_SYSTEM } from './prompts';

const sdk = vi.hoisted(() => ({
  generateContent: vi.fn(),
  getAI: vi.fn(),
  getGenerativeModel: vi.fn(),
}));

vi.mock('firebase/ai', async (original) => ({
  ...(await original<typeof import('firebase/ai')>()),
  getAI: sdk.getAI,
  getGenerativeModel: sdk.getGenerativeModel,
}));

const askRequest: AskRequest = {
  kind: 'question',
  content: { question: 'Why?', summary: 'So.', keyPoints: ['A'] },
  question: 'Why?',
};

const reason = (error: unknown) => (error instanceof AiError ? error.reason : error);

const response = (finishReason?: string, blockReason?: string) =>
  ({
    candidates: finishReason ? [{ finishReason }] : [],
    ...(blockReason ? { promptFeedback: { blockReason } } : {}),
  }) as unknown as GenerateContentResponse;

describe('toAiError', () => {
  it.each([
    ['a 429', new AIError(AIErrorCode.FETCH_ERROR, 'x', { status: 429 }), 'quota'],
    ['a 500', new AIError(AIErrorCode.FETCH_ERROR, 'x', { status: 500 }), 'unavailable'],
    ['a 503', new AIError(AIErrorCode.FETCH_ERROR, 'x', { status: 503 }), 'unavailable'],
    ['a 400', new AIError(AIErrorCode.FETCH_ERROR, 'x', { status: 400 }), 'failed'],
    ['a fetch with no status', new AIError(AIErrorCode.FETCH_ERROR, 'x'), 'network'],
    [
      'an unreachable server',
      new AIError(AIErrorCode.ERROR, 'Error fetching from https://example.com: Failed to fetch'),
      'network',
    ],
    ['another SDK error', new AIError(AIErrorCode.ERROR, 'Something else'), 'failed'],
    [
      'an App Check failure',
      new AIError(
        AIErrorCode.ERROR,
        'Error fetching from https://example.com: AppCheck: Requests throttled (appCheck/throttled)',
      ),
      'failed',
    ],
    [
      'App Check offline',
      new AIError(
        AIErrorCode.ERROR,
        'Error fetching from https://example.com: AppCheck: Fetch network request failed (appCheck/fetch-network-error)',
      ),
      'network',
    ],
    [
      'a safety stop',
      new AIError(AIErrorCode.RESPONSE_ERROR, 'x', { response: response('SAFETY') }),
      'blocked',
    ],
    [
      'a blocked prompt',
      new AIError(AIErrorCode.RESPONSE_ERROR, 'x', { response: response(undefined, 'OTHER') }),
      'blocked',
    ],
    [
      'a language the model does not support',
      new AIError(AIErrorCode.RESPONSE_ERROR, 'x', { response: response('LANGUAGE') }),
      'blocked',
    ],
    [
      'an answer cut off by length',
      new AIError(AIErrorCode.RESPONSE_ERROR, 'x', { response: response('MAX_TOKENS') }),
      'invalid-output',
    ],
    ['a project without the API', new AIError(AIErrorCode.API_NOT_ENABLED, 'x'), 'failed'],
    ['the SDK timeout', new DOMException('Timeout has expired.', 'AbortError'), 'unavailable'],
    ['an unknown error', new TypeError('x'), 'failed'],
  ])('maps %s', (_, error, expected) => {
    expect(reason(toAiError(error))).toBe(expected);
  });

  it('keeps a cancelled request an AbortError, so callers can ignore it', () => {
    const controller = new AbortController();
    controller.abort();
    const error = new DOMException('Aborted', 'AbortError');

    expect(toAiError(error, controller.signal)).toBe(error);
  });
});

describe('createGeminiClient', () => {
  beforeEach(() => {
    sdk.generateContent.mockReset();
    sdk.getAI.mockReset().mockReturnValue({});
    sdk.getGenerativeModel.mockReset().mockReturnValue({ generateContent: sdk.generateContent });
  });

  it('asks for JSON that follows the schema, with a timeout, and forwards the signal', async () => {
    sdk.generateContent.mockResolvedValue({
      response: { text: () => JSON.stringify({ answer: 'Because.' }) },
    });
    const signal = new AbortController().signal;

    const answer = await createGeminiClient().ask(askRequest, { signal });

    expect(answer).toBe('Because.');
    const [, params, options] = sdk.getGenerativeModel.mock.calls[0] ?? [];
    expect(params).toEqual({
      model: AI_MODEL,
      systemInstruction: ASK_SYSTEM,
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: ANSWER_JSON_SCHEMA,
      },
    });
    expect(options).toEqual({ timeout: 60_000 });
    expect(sdk.generateContent).toHaveBeenCalledWith(
      { contents: [{ role: 'user', parts: [{ type: 'text', text: expect.any(String) }] }] },
      { signal },
    );
  });

  it('starts the AI service on the first request, after App Check is running, and only once', async () => {
    sdk.generateContent.mockResolvedValue({
      response: { text: () => JSON.stringify({ answer: 'Because.' }) },
    });

    const client = createGeminiClient();
    expect(sdk.getAI).not.toHaveBeenCalled();
    await client.ask(askRequest);
    await client.ask(askRequest);

    expect(sdk.getAI).toHaveBeenCalledTimes(1);
  });

  const transcribe = () =>
    createGeminiClient()
      .transcribe({ audio: 'AAAA', mimeType: 'audio/webm', languages: [] })
      .catch((failure: unknown) => failure);

  it('reports a failed request as AiError', async () => {
    sdk.generateContent.mockRejectedValue(
      new AIError(AIErrorCode.FETCH_ERROR, 'x', { status: 429 }),
    );

    expect(reason(await transcribe())).toBe('quota');
  });

  it('reports a project that is not set up as AiError', async () => {
    sdk.getGenerativeModel.mockImplementation(() => {
      throw new AIError(AIErrorCode.NO_API_KEY, 'No API key.');
    });

    expect(reason(await transcribe())).toBe('failed');
  });
});
