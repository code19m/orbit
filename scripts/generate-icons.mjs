#!/usr/bin/env node
// Renders the PNG app icons from public/favicon.svg with Playwright's Chromium.
// Run after changing the icon: `pnpm icons` (needs `pnpm exec playwright install chromium`).
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const PUBLIC = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'public');
const source = readFileSync(join(PUBLIC, 'favicon.svg'), 'utf8');

/**
 * name, pixel size, corner radius (0 = full-bleed square, the platform applies its own mask),
 * glyph scale (maskable icons keep the glyph inside the central 80% safe zone).
 */
const ICONS = [
  ['icon-192.png', 192, 112, 1],
  ['icon-512.png', 512, 112, 1],
  ['icon-maskable-512.png', 512, 0, 0.8],
  ['apple-touch-icon.png', 180, 0, 0.9],
];

function variant(size, radius, scale) {
  return source
    .replace('<svg ', `<svg width="${size}" height="${size}" `)
    .replace('rx="112"', `rx="${radius}"`)
    .replace(
      '<g id="glyph">',
      `<g id="glyph" transform="translate(256 256) scale(${scale}) translate(-256 -256)">`,
    );
}

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [name, size, radius, scale] of ICONS) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${variant(size, radius, scale)}</body></html>`,
  );
  await page.screenshot({
    path: join(PUBLIC, name),
    omitBackground: true,
    clip: { x: 0, y: 0, width: size, height: size },
  });
  console.log(`wrote public/${name}`);
}
await browser.close();
