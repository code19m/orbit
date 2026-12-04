import { onSnapshot, type Query } from 'firebase/firestore';
import { type Accessor, createMemo, from } from 'solid-js';
import { readDoc } from './convert';

/**
 * A subscription: calls `next` with every new value until the returned function is called.
 * It is the callback form of Solid's `from()` sources, and is easy to test without Solid.
 */
export type Source<T> = (next: (value: T) => void, error: (error: unknown) => void) => () => void;

/** Follows a query; each snapshot becomes the list of documents that pass `parse`. */
export function queryStream<T>(
  query: Query,
  parse: (id: string, data: unknown) => T | null,
): Source<T[]> {
  return (next, error) =>
    onSnapshot(
      query,
      (snapshot) =>
        next(
          snapshot.docs.flatMap((doc) => {
            const value = readDoc(doc, parse);
            return value === null ? [] : [value];
          }),
        ),
      error,
    );
}

/**
 * A Solid value that follows a source. Until the first value arrives, reading it suspends the
 * nearest `<Loading>`; a failure goes to the nearest `<Errored>`. When `source` reads signals,
 * the subscription is replaced each time they change.
 */
export function live<T>(source: () => Source<T>): Accessor<T> {
  return createMemo(() => from(source()));
}
