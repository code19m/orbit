#!/usr/bin/env node
// Checks the performance budget in docs/architecture.md §9: the JavaScript the first route
// loads must stay at or under 150 KB gzipped. "First route" means the HTML entry chunk plus
// every chunk it imports statically (lazy routes are dynamic imports and are not counted).
// It reads Vite's build manifest (build.manifest in vite.config.ts) rather than parsing HTML.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const BUDGET_KB = 150;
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
for (const key of seen) {
  const file = manifest[key].file;
  if (!file.endsWith('.js')) continue;
  const bytes = gzipSync(readFileSync(join(DIST, file)), { level: 9 }).length;
  total += bytes;
  rows.push(`  ${(bytes / 1024).toFixed(1).padStart(7)} KB  ${file}`);
}

const totalKb = total / 1024;
console.log(
  `First-route JavaScript (gzipped):\n${rows.join('\n')}\n  ${totalKb.toFixed(1).padStart(7)} KB  total (budget ${BUDGET_KB} KB)`,
);
if (totalKb > BUDGET_KB) {
  console.error(`Over budget by ${(totalKb - BUDGET_KB).toFixed(1)} KB.`);
  process.exit(1);
}
