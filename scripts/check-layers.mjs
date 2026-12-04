#!/usr/bin/env node
// Enforces the layer rules in docs/architecture.md §4 ("Layers and dependency rule").
// Every import in src/ is checked against the layer it lives in. Exit code 1 on any violation.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');

/**
 * Per layer: which src layers it may import, and which packages.
 * A package entry matches the package itself and its subpaths ("firebase" matches "firebase/app").
 */
const RULES = {
  domain: { layers: ['domain'], packages: ['ts-fsrs', 'valibot'] },
  platform: { layers: ['platform', 'domain'], packages: ['solid-js'] },
  data: { layers: ['data', 'domain', 'platform'], packages: ['firebase', 'solid-js', 'valibot'] },
  ai: { layers: ['ai', 'domain'], packages: ['firebase/ai', 'valibot'] },
  ui: { layers: ['ui', 'styles'], packages: ['solid-js', '@solidjs/web', '@kobalte/core'] },
  features: {
    layers: ['features', 'ui', 'data', 'ai', 'domain', 'platform', 'styles'],
    packages: ['solid-js', '@solidjs/web', '@solidjs/router'],
  },
  app: {
    layers: ['app', 'features', 'ui', 'data', 'ai', 'domain', 'platform', 'styles'],
    packages: [
      'solid-js',
      '@solidjs/web',
      '@solidjs/router',
      'virtual:pwa-register',
      '@fontsource',
    ],
  },
  styles: { layers: ['styles'], packages: ['@fontsource'] },
  test: { layers: ['test'], packages: ['solid-js', '@solidjs/web', 'vitest'] },
};

/** Only these layers may import these packages, whatever RULES say elsewhere. */
const EXCLUSIVE = [
  { pkg: 'firebase/ai', only: 'ai' },
  { pkg: 'firebase', only: 'data' },
];

/** Packages any test file may import. */
const TEST_PACKAGES = [
  'vitest',
  '@testing-library/dom',
  '@testing-library/user-event',
  'solid-js',
  '@solidjs/web',
];

const IMPORT_RE =
  /(?:^|[\s;])(?:import|export)\s+(?:type\s+)?(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.(ts|tsx|css)$/.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

function layerOf(file) {
  const [first] = relative(SRC, file).split(sep);
  return first?.includes('.') ? 'app' : first; // files directly in src/ (main.tsx) belong to app
}

function matchesPackage(spec, pkg) {
  return spec === pkg || spec.startsWith(`${pkg}/`) || spec.startsWith(`${pkg}-`);
}

function resolveTarget(file, spec) {
  if (spec.startsWith('~/')) return join(SRC, spec.slice(2));
  if (spec.startsWith('.')) return resolve(dirname(file), spec);
  return null;
}

const violations = [];

for (const file of walk(SRC)) {
  const layer = layerOf(file);
  const rule = RULES[layer];
  const rel = relative(ROOT, file);
  if (!rule) {
    violations.push(
      `${rel}: unknown layer "${layer}". Add it to scripts/check-layers.mjs and docs/architecture.md.`,
    );
    continue;
  }
  const isTest = /\.test\.tsx?$/.test(file);
  const source = readFileSync(file, 'utf8');
  if (file.endsWith('.css')) continue;

  for (const match of source.matchAll(IMPORT_RE)) {
    const spec = match[1] ?? match[2];
    if (!spec || spec.startsWith('node:')) {
      if (spec?.startsWith('node:') && !isTest)
        violations.push(`${rel}: imports "${spec}" in app code`);
      continue;
    }
    const target = resolveTarget(file, spec);

    if (target) {
      if (!target.startsWith(SRC)) {
        violations.push(`${rel}: imports "${spec}" from outside src/`);
        continue;
      }
      const targetLayer = layerOf(target);
      if (isTest && targetLayer === 'test') continue;
      if (!rule.layers.includes(targetLayer)) {
        violations.push(
          `${rel}: layer "${layer}" may not import layer "${targetLayer}" ("${spec}")`,
        );
        continue;
      }
      // One feature never imports another feature's internals: only its index.
      if (layer === 'features' && targetLayer === 'features') {
        const [, ownFeature] = relative(SRC, file).split(sep);
        const parts = relative(SRC, target).split(sep);
        const otherFeature = parts[1];
        const isIndex =
          parts.length === 2 || (parts.length === 3 && /^index(\.tsx?)?$/.test(parts[2] ?? ''));
        if (otherFeature !== ownFeature && !isIndex) {
          violations.push(
            `${rel}: imports internals of feature "${otherFeature}" ("${spec}"); use its index.ts`,
          );
        }
      }
      continue;
    }

    // Package import.
    const exclusive = EXCLUSIVE.find((e) => matchesPackage(spec, e.pkg));
    if (exclusive && exclusive.only !== layer) {
      violations.push(`${rel}: only layer "${exclusive.only}" may import "${spec}"`);
      continue;
    }
    const allowed =
      rule.packages.some((pkg) => matchesPackage(spec, pkg)) ||
      (isTest && TEST_PACKAGES.some((pkg) => matchesPackage(spec, pkg)));
    if (!allowed) violations.push(`${rel}: layer "${layer}" may not import package "${spec}"`);
  }
}

if (violations.length > 0) {
  console.error(`Layer check failed (${violations.length}):\n  ${violations.join('\n  ')}`);
  process.exit(1);
}
console.log('Layer check passed.');
