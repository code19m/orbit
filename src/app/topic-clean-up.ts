import { createEffect } from 'solid-js';
import { live } from '~/data/live';
import { moveToTopicList, oldTopicsStream } from '~/data/topics';
import type { AppServices } from '~/features/context';

/**
 * Moves the topics that earlier versions stored to the learner's one list (ADR 0019), in the
 * background, when the app starts and finds some. The learner waits for nothing: every screen
 * shows only topics on the list. A move that stopped, such as without a connection, starts
 * again when the connection returns or at the next start, and finishes.
 */
export function startTopicCleanUp(app: AppServices): void {
  const { store } = app;
  const found = live(() => oldTopicsStream(store));
  let running = false;

  createEffect(
    () => found() && app.online(),
    (needed) => {
      if (!needed || running) return;
      running = true;
      moveToTopicList(store, app.now())
        .catch((error) => console.error('Could not move the topics to the list.', error))
        .finally(() => {
          running = false;
        });
    },
  );
}
