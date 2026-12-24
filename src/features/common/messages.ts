import { AiError, type AiFailure } from '~/ai/client';
import { cutText } from '~/domain/text';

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

/** The most of an item's text a message repeats. */
const QUOTE_LENGTH = 40;

/** The learner's own text inside a message, cut when it is long. */
export function quoted(text: string): string {
  const line = text.trim().replace(/\s+/g, ' ');
  const cut = cutText(line, QUOTE_LENGTH);
  return cut === line ? `“${line}”` : `“${cut.trimEnd()}…”`;
}

/**
 * The hint on an action that needs the server or the AI while there is no connection (ADR 0008),
 * such as "Editing needs a connection." The banner says that there is none.
 */
export function needsConnection(action: string): string {
  return `${action} needs a connection.`;
}
