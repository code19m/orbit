import { type Accessor, createMemo } from 'solid-js';
import { NEW_CARDS_LIMIT, newCardsStream } from '~/data/cards';
import { live, type Source, startingWith } from '~/data/live';
import type { Card } from '~/data/schemas';
import type { AppServices } from '~/features/context';

/** No topic chosen: the app-wide list of new cards is used instead. */
const NO_CARDS: Source<null> = (next) => {
  next(null);
  return () => {};
};

/**
 * The first page of new cards that practice chooses from, for Today and Practice alike. A topic's
 * new cards come from their own query, because the app-wide list holds only the oldest ones.
 * `atOnce` shows those among the oldest ones until the topic's own list is there, unless there
 * may be some that are all newer.
 */
export function createFreshCards(
  app: AppServices,
  topicId: Accessor<string | undefined>,
  { atOnce = false } = {},
): Accessor<Card[]> {
  const among = (id: string) => app.practice.fresh().filter((card) => card.topicIds.includes(id));
  const known = createMemo(() => {
    const id = topicId();
    if (!atOnce || id === undefined) return false;
    return app.practice.fresh().length < NEW_CARDS_LIMIT || among(id).length > 0;
  });
  const ofTopic = live<Card[] | null>(() => {
    const id = topicId();
    if (id === undefined) return NO_CARDS;
    const cards = newCardsStream(app.store, id);
    return known() ? startingWith<Card[] | null>(null, cards) : cards;
  });
  return () => {
    const id = topicId();
    return id === undefined ? app.practice.fresh() : (ofTopic() ?? among(id));
  };
}
