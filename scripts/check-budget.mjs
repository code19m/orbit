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
for (const match of html.matchAll(/<script[^>]+type="module"[^>]+src="([^"]+)"/g))
  files.add(match[1]);
for (const match of html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/g))
  files.add(match[1]);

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
