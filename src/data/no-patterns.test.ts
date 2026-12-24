import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { RE2JS } from './no-patterns';

/** Where Firestore's browser build uses `re2js`: the classes, and what they call. */
function usesOfRe2js(): string[] {
  const firebase = createRequire(import.meta.url).resolve('firebase/firestore');
  const dist = dirname(createRequire(firebase).resolve('@firebase/firestore'));
  const uses = readdirSync(dist)
    .filter((file) => file.endsWith('.esm.js'))
    .flatMap((file) => {
      const code = readFileSync(join(dist, file), 'utf8');
      return [...code.matchAll(/\bRE2JS\.\w+/g)].map((use) => {
        const owner = [...code.slice(0, use.index).matchAll(/^class (?:__PRIVATE_)?(\w+)/gm)].at(
          -1,
        );
        return `${owner?.[1]}: ${use[0]}`;
      });
    });
  return [...new Set(uses)].sort();
}

// Fails when a new version of Firestore uses the package for more: then it has to come back.
it('stands in for re2js only where Firestore matches the patterns of pipeline queries', () => {
  expect(usesOfRe2js()).toEqual([
    'CoreLike: RE2JS.compile',
    'CoreRegexContains: RE2JS.compile',
    'CoreRegexMatch: RE2JS.compile',
  ]);
  expect(() => RE2JS.compile()).toThrow();
});
