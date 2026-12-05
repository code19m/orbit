import { AiError, type AiFailure } from '~/ai/client';

/** What the learner reads when an AI action fails (screens.md §11). */
export const AI_MESSAGES: Readonly<Record<AiFailure, string>> = {
  quota: 'The AI has reached its limit for now. Try again in a few minutes.',
  network: 'Could not reach the AI. Check your connection.',
  unavailable: 'The AI is busy. Try again later.',
  blocked: 'The AI could not write this. Try different words.',
  'invalid-output': "The AI's answer was not usable. Try again.",
  failed: 'The AI could not answer. Try again later.',
};

/** The message for a failed AI call; anything that is not an AiError counts as `failed`. */
export function aiMessage(error: unknown): string {
  return AI_MESSAGES[error instanceof AiError ? error.reason : 'failed'];
}

/** A stored draft error is an AiFailure reason; anything else reads as `failed`. */
export function draftErrorMessage(reason: string | null): string {
  return reason !== null && Object.hasOwn(AI_MESSAGES, reason)
    ? AI_MESSAGES[reason as AiFailure]
    : AI_MESSAGES.failed;
}

export const SAVE_FAILED = 'Could not save. Try again.';

/** Undo of a capture failed; the item can still be discarded from the Inbox. */
export const UNDO_FAILED = 'Could not undo. You can discard the item in the Inbox.';

/**
 * The hint on an action that writes or calls the AI while offline (ADR 0008), for example
 * "No connection. Saving needs the internet."
 */
export function needsConnection(action: string): string {
  return `No connection. ${action} needs the internet.`;
}
