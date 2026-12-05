#!/usr/bin/env node
// Checks the performance budget in docs/architecture.md §9: the JavaScript the first route
// loads must stay at or under 150 KB gzipped. "First route" means the HTML entry chunk plus
// every chunk it imports statically (lazy routes are dynamic imports and are not counted).
// It reads Vite's build manifest (build.manifest in vite.config.ts) rather than parsing HTML.
// It also fails when a first-route chunk contains a package that only later screens need, read
// from the chunk's source map: Firebase loads after the first paint, and valibot and ts-fsrs come
// with the screens that use them.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const BUDGET_KB = 150;
/** Packages that must stay out of the first route. */
const LATER_PACKAGES = ['firebase', '@firebase', 'valibot', 'ts-fsrs'];
const DIST = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'dist');
const manifestPath = join(DIST, '.vite', 'manifest.json');

if (!existsSync(manifestPath)) {
  console.error('dist/.vite/manifest.json not found. Run `pnpm build` first.');
  process.exit(1);
}

/** @type {Record<string, { file: string; isEntry?: boolean; imports?: string[] }>} */
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const entries = Object.keys(manifest).filter((key) => manifest[key].isEntry);
if (entries.length === 0) {
  console.error('The build manifest has no entry chunk, so nothing was measured.');
  process.exit(1);
}

const seen = new Set();
const visit = (key) => {
  if (seen.has(key) || !manifest[key]) return;
  seen.add(key);
  for (const child of manifest[key].imports ?? []) visit(child);
};
for (const entry of entries) visit(entry);

let total = 0;
const rows = [];
const misplaced = new Set();
const unmapped = [];
for (const key of seen) {
  const file = manifest[key].file;
  if (!file.endsWith('.js')) continue;
  const bytes = gzipSync(readFileSync(join(DIST, file)), { level: 9 }).length;
  total += bytes;
  rows.push(`  ${(bytes / 1024).toFixed(1).padStart(7)} KB  ${file}`);
  const mapPath = join(DIST, `${file}.map`);
  if (!existsSync(mapPath)) {
    unmapped.push(file);
    continue;
  }
  for (const source of JSON.parse(readFileSync(mapPath, 'utf8')).sources ?? []) {
    const pkg = LATER_PACKAGES.find((name) => source.includes(`/node_modules/${name}/`));
    if (pkg) misplaced.add(pkg);
  }
}

const totalKb = total / 1024;
console.log(
  `First-route JavaScript (gzipped):\n${rows.join('\n')}\n  ${totalKb.toFixed(1).padStart(7)} KB  total (budget ${BUDGET_KB} KB)`,
);
if (totalKb > BUDGET_KB) {
  console.error(`Over budget by ${(totalKb - BUDGET_KB).toFixed(1)} KB.`);
  process.exit(1);
}
if (unmapped.length > 0) {
  console.error(
    `No source map for ${unmapped.join(', ')}, so its packages cannot be checked. ` +
      'Keep build.sourcemap on in vite.config.ts.',
  );
  process.exit(1);
}
if (misplaced.size > 0) {
  console.error(
    `The first route contains ${[...misplaced].join(', ')}, which only later screens need. ` +
      'Look for a static import that pulls it in, or a change to "sideEffects" in package.json.',
  );
  process.exit(1);
}
