import { type DocumentSnapshot, Timestamp } from 'firebase/firestore';

/**
 * Firestore returns Timestamps; the domain works with Dates. Converts every Timestamp in a
 * document, at any depth. Writes need no conversion: Firestore stores a Date as a Timestamp.
 */
export function toDates(value: unknown): unknown {
  if (value instanceof Timestamp) return value.toDate();
  if (Array.isArray(value)) return value.map(toDates);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, toDates(field)]));
  }
  return value;
}

const reported = new Set<string>();

/**
 * Reads a document through its parser. A document that does not match is left out and
 * reported once in the console, so one damaged document never breaks a whole list.
 */
export function readDoc<T>(
  snapshot: DocumentSnapshot,
  parse: (id: string, data: unknown) => T | null,
): T | null {
  if (!snapshot.exists()) return null;
  const parsed = parse(snapshot.id, toDates(snapshot.data()));
  if (parsed === null && !reported.has(snapshot.ref.path)) {
    reported.add(snapshot.ref.path);
    console.error(`Orbit left out a damaged document: ${snapshot.ref.path}`);
  }
  return parsed;
}
