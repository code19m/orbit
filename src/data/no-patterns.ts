/**
 * Stands in for the package `re2js` in the app (vite.config.ts). Firestore imports it to match
 * the patterns of pipeline queries, which Orbit does not use, and it is 45 KB of gzipped code
 * that every start would wait for. Firestore handles the error as a pattern it cannot read.
 */
export const RE2JS = {
  compile(): never {
    throw new Error('Pattern matching is not part of this app.');
  },
};
