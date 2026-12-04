import { onSnapshot, type Query } from 'firebase/firestore';
import { type Accessor, createMemo, from } from 'solid-js';
import { readDoc } from './convert';

/**
 * A subscription: calls `next` with every new value until the returned function is called.
 * It is the callback form of Solid's `from()` sources, and is easy to test without Solid.
 */
export type Source<T> = (next: (value: T) => void, error: (error: unknown) => void) => () => void;

/**
 * Follows a query; each snapshot becomes the list of documents that pass `parse`.
 *
 * The first value waits for the server. A listener's first snapshot may come from the local
 * cache, which holds only the documents other listeners happen to follow, so it can be an
 * incomplete list that looks complete. After that, a snapshot is passed on only when
 * documents changed, not for metadata-only changes (a write confirmed, the cache state), so a
 * new list always means new data. The draft worker relies on that.
 */
export function queryStream<T>(
  query: Query,
  parse: (id: string, data: unknown) => T | null,
): Source<T[]> {
  return (next, error) => {
    let synced = false;
    return onSnapshot(
      query,
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!synced) {
          if (snapshot.metadata.fromCache) return;
          synced = true;
        } else if (snapshot.docChanges().length === 0) {
          return;
        }
        next(
          snapshot.docs.flatMap((doc) => {
            const value = readDoc(doc, parse);
            return value === null ? [] : [value];
          }),
        );
      },
      error,
    );
  };
}

/**
 * A Solid value that follows a source. Until the first value arrives, reading it suspends the
 * nearest `<Loading>`; a failure goes to the nearest `<Errored>`. When `source` reads signals,
 * the subscription is replaced each time they change.
 */
export function live<T>(source: () => Source<T>): Accessor<T> {
  return createMemo(() => from(source()));
}
