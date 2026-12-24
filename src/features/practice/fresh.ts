import type { Accessor } from 'solid-js';
import { newCardsStream } from '~/data/cards';
import { live, type Source } from '~/data/live';
import type { Card } from '~/data/schemas';
import type { AppServices } from '~/features/context';

/** No topic chosen: the app-wide list of new cards is used instead. */
const NO_CARDS: Source<Card[]> = (next) => {
  next([]);
  return () => {};
};

/**
 * The first page of new cards that practice chooses from, for Today and Practice alike. A topic's
 * new cards come from their own query, because the app-wide list holds only the oldest ones.
 */
export function createFreshCards(
  app: AppServices,
  topicId: Accessor<string | undefined>,
): Accessor<Card[]> {
  const topicFresh = live(() => {
    const id = topicId();
    return id === undefined ? NO_CARDS : newCardsStream(app.store, id);
  });
  return () => (topicId() === undefined ? app.practice.fresh() : topicFresh());
}
