#!/usr/bin/env node
// Checks the performance budget in docs/architecture.md §9: the JavaScript the first route
// loads (entry script plus its modulepreloads) must stay at or under 150 KB gzipped.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const BUDGET_KB = 150;
const DIST = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'dist');
const indexPath = join(DIST, 'index.html');

if (!existsSync(indexPath)) {
  console.error('dist/index.html not found. Run `pnpm build` first.');
  process.exit(1);
}

const html = readFileSync(indexPath, 'utf8');
const files = new Set();
// Attribute order is not fixed, so each tag is matched first and its attributes read after.
for (const [tag] of html.matchAll(/<script\b[^>]*>/g)) {
  if (/\btype="module"/.test(tag)) files.add(tag.match(/\bsrc="([^"]+)"/)?.[1]);
}
for (const [tag] of html.matchAll(/<link\b[^>]*>/g)) {
  if (/\brel="modulepreload"/.test(tag)) files.add(tag.match(/\bhref="([^"]+)"/)?.[1]);
}
files.delete(undefined);
if (files.size === 0) {
  console.error('No entry script found in dist/index.html, so nothing was measured.');
  process.exit(1);
}

let total = 0;
const rows = [];
for (const file of files) {
  const bytes = gzipSync(readFileSync(join(DIST, file.replace(/^\//, ''))), { level: 9 }).length;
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
