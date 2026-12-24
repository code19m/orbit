import { createEffect, createMemo, createSignal } from 'solid-js';
import { useApp } from '~/features/context';
import { draftView } from './draft-view';

/** What the list's status says. Empty when no card is being written. */
const beingWritten = (count: number) =>
  count === 0 ? '' : `${count} ${count === 1 ? 'card' : 'cards'} being written`;

/**
 * How long the number of cards being written stays the same before the status says it. Paste
 * many starts many drafts, and they finish one after another: each change would be read out.
 */
export const STATUS_PAUSE_MS = 2000;

/**
 * One status for screen readers beside a list of Inbox rows (screens.md §6): a live region in
 * each row would talk over the others. It says the number once it stops changing for a moment.
 */
export function WritingStatus() {
  const app = useApp();
  const writing = createMemo(
    () =>
      app.inbox().filter((item) => draftView(item, app.clock(), app.online()).state === 'writing')
        .length,
  );
  const [said, setSaid] = createSignal(0);
  createEffect(writing, (count) => {
    const timer = setTimeout(() => setSaid(count), STATUS_PAUSE_MS);
    return () => clearTimeout(timer);
  });
  return (
    <p class="visually-hidden" role="status">
      {beingWritten(said())}
    </p>
  );
}
