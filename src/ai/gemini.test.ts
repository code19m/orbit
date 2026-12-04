import { AIError, AIErrorCode, type GenerateContentResponse } from 'firebase/ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiError } from './client';
import { AI_MODEL, createGeminiClient, toAiError } from './gemini';

const sdk = vi.hoisted(() => ({
  generateContent: vi.fn(),
  getGenerativeModel: vi.fn(),
}));

vi.mock('firebase/ai', async (original) => ({
  ...(await original<typeof import('firebase/ai')>()),
  getAI: vi.fn(() => ({})),
  getGenerativeModel: sdk.getGenerativeModel,
}));

const reason = (error: unknown) => (error instanceof AiError ? error.reason : error);

const response = (finishReason?: string, blockReason?: string) =>
  ({
    candidates: finishReason ? [{ finishReason }] : [],
    ...(blockReason ? { promptFeedback: { blockReason } } : {}),
  }) as unknown as GenerateContentResponse;

describe('toAiError', () => {
  it.each([
    ['a 429', new AIError(AIErrorCode.FETCH_ERROR, 'x', { status: 429 }), 'quota'],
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
    sdk.getGenerativeModel.mockReset().mockReturnValue({ generateContent: sdk.generateContent });
  });

  it('asks for JSON that follows the schema, with a timeout, and forwards the signal', async () => {
    sdk.generateContent.mockResolvedValue({
      response: { text: () => JSON.stringify({ answer: 'Because.' }) },
    });
    const signal = new AbortController().signal;

    const answer = await createGeminiClient().ask(
      {
        kind: 'question',
        content: { question: 'Why?', summary: 'So.', keyPoints: ['A'] },
        question: 'Why?',
      },
      { signal },
    );

    expect(answer).toBe('Because.');
    const [, params, options] = sdk.getGenerativeModel.mock.calls[0] ?? [];
    expect(params).toMatchObject({
      model: AI_MODEL,
      systemInstruction: expect.any(String),
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: expect.any(Object),
      },
    });
    expect(options).toEqual({ timeout: expect.any(Number) });
    expect(sdk.generateContent).toHaveBeenCalledWith(
      { contents: [{ role: 'user', parts: [{ type: 'text', text: expect.any(String) }] }] },
      { signal },
    );
  });

  it('reports SDK failures as AiError', async () => {
    sdk.generateContent.mockRejectedValue(
      new AIError(AIErrorCode.FETCH_ERROR, 'x', { status: 429 }),
    );

    const error = await createGeminiClient()
      .transcribe({ audio: 'AAAA', mimeType: 'audio/webm', languages: [] })
      .catch((caught: unknown) => caught);

    expect(reason(error)).toBe('quota');
  });
});
