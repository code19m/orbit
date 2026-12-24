import { createEffect } from 'solid-js';
import { isUnavailable } from '~/data/errors';
import { live } from '~/data/live';
import { hasWordWithoutTopic, moveToTopicList, oldTopicsStream } from '~/data/topics';
import type { AppServices } from '~/features/context';

/**
 * Moves what earlier versions of the app stored to the learner's one list of topics (ADR 0019),
 * in the background, once per start of the app: a move reads the whole library. The learner
 * waits for nothing, as every screen shows only topics on the list. A move that stopped, such
 * as without a connection, starts again the next time the connection returns, or at the next
 * start at the latest, and finishes.
 */
export function startTopicCleanUp(app: AppServices): void {
  const { store } = app;
  const oldTopics = live(() => oldTopicsStream(store));
  let running = false;
  let done = false;

  const cleanUp = async (found: boolean) => {
    if (found || (await hasWordWithoutTopic(store))) await moveToTopicList(store, app.now());
    done = true;
  };

  createEffect(
    () => ({ found: oldTopics(), online: app.online() }),
    ({ found, online }) => {
      if (!online || running || done) return;
      running = true;
      cleanUp(found)
        .catch((error: unknown) => {
          // Without a connection it is expected to stop. Every other failure is reported.
          if (!isUnavailable(error)) console.error('Orbit:', error);
        })
        .finally(() => {
          running = false;
        });
    },
  );
}
