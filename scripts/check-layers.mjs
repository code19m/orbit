#!/usr/bin/env node
// Enforces the layer rules in docs/architecture.md §4 ("Layers and dependency rule"):
// 1. every import in src/ is checked against the layer it lives in, and
// 2. domain/ stays pure: no clock, randomness or browser globals (they are injected), and
// 3. the first route imports no folder index (see the end of this file).
// Exit code 1 on any violation.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const SOURCE_FILE = /\.(?:[mc]?[jt]sx?)$/;

/**
 * Per layer: the src layers it may import, and the packages it may import.
 * A package entry matches the package and its subpaths ("firebase" matches "firebase/app").
 */
const RULES = {
  domain: { layers: ['domain'], packages: ['ts-fsrs', 'valibot'] },
  platform: { layers: ['platform', 'domain'], packages: ['solid-js'] },
  data: { layers: ['data', 'platform', 'domain'], packages: ['firebase', 'solid-js', 'valibot'] },
  ai: { layers: ['ai', 'domain'], packages: ['firebase/ai', 'valibot'] },
  ui: { layers: ['ui', 'styles'], packages: ['solid-js', '@solidjs/web', '@kobalte/core'] },
  features: {
    layers: ['features', 'ui', 'data', 'ai', 'platform', 'domain'],
    packages: ['solid-js', '@solidjs/web', '@solidjs/router'],
  },
  app: {
    layers: ['app', 'features', 'ui', 'data', 'ai', 'platform', 'domain', 'styles'],
    packages: ['solid-js', '@solidjs/web', '@solidjs/router', 'virtual:pwa-register'],
  },
  styles: {
    layers: ['styles'],
    packages: ['@fontsource/noto-sans', '@fontsource-variable/golos-text'],
  },
  // Shared test helpers; fixtures take the shapes of domain and data types.
  test: { layers: ['test', 'domain', 'data'], packages: ['solid-js', '@solidjs/web', 'vitest'] },
};

/** Only this layer may import the package, whatever RULES say elsewhere. Most specific first. */
const EXCLUSIVE = [
  { pkg: 'firebase/ai', only: 'ai' },
  { pkg: 'firebase', only: 'data' },
];

/** Packages wrapped by a single module (ADR 0006: only the scheduler knows ts-fsrs). */
const SINGLE_FILE = [{ pkg: 'ts-fsrs', file: 'src/domain/scheduler.ts' }];

/** Packages any test file may import, in addition to its layer's packages. */
const TEST_PACKAGES = [
  'vitest',
  '@testing-library/dom',
  '@testing-library/user-event',
  'solid-js',
  '@solidjs/web',
];

/** domain/ must receive time, randomness and the outside world as arguments. */
const DOMAIN_FORBIDDEN = [
  { re: /\bDate\.now\s*\(/, why: 'reads the clock; take `now` as an argument' },
  { re: /\bnew\s+Date\s*\(\s*\)/, why: 'reads the clock; take `now` as an argument' },
  { re: /\bMath\.random\s*\(/, why: 'uses randomness; take a random source as an argument' },
  {
    re: /\bcrypto\.(?:randomUUID|getRandomValues)\s*\(/,
    why: 'uses randomness; take ids as arguments',
  },
  { re: /\bperformance\.now\s*\(/, why: 'reads the clock' },
  {
    re: /\b(?:window|document|navigator|localStorage|sessionStorage|location|fetch|setTimeout|setInterval)\b/,
    why: 'uses a browser or I/O global',
  },
];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return SOURCE_FILE.test(name) && !name.endsWith('.d.ts') ? [path] : [];
  });
}

/** Removes comments but keeps strings, so `'https://x'` survives and `/* x *\/` inside calls goes. */
function stripComments(source) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') {
        out += next ?? '';
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i += 1;
    } else if (c === '"' || c === "'" || c === '`') {
      quote = c;
      out += c;
      i += 1;
    } else if (c === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
    } else if (c === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
      out += ' ';
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

/** Every module specifier in a file. Non-literal dynamic imports are reported as violations. */
function findImports(code) {
  const specs = [];
  const problems = [];
  const STATIC = /\b(?:import|export)\b(?:[\s\w{},*$]*?\bfrom\b)?\s*(['"])([^'"\n]+)\1/g;
  for (const match of code.matchAll(STATIC)) specs.push(match[2]);
  for (const match of code.matchAll(/\bimport\s*\(\s*([^)]*?)\s*\)/g)) {
    const literal = match[1].match(/^(['"])([^'"`]+)\1$/);
    if (literal) specs.push(literal[2]);
    else problems.push(`dynamic import with a non-literal specifier: import(${match[1]})`);
  }
  if (/\bimport\.meta\.glob\b/.test(code)) problems.push('import.meta.glob is not allowed');
  return { specs, problems };
}

function layerOf(file) {
  const [first] = relative(SRC, file).split(sep);
  return first && SOURCE_FILE.test(first) ? 'app' : first; // files directly in src/ belong to app
}

function matchesPackage(spec, pkg) {
  return spec === pkg || spec.startsWith(`${pkg}/`);
}

function resolveTarget(file, spec) {
  if (spec.startsWith('~/')) return join(SRC, spec.slice(2));
  if (spec.startsWith('.')) return resolve(dirname(file), spec);
  return null;
}

const violations = [];

for (const file of walk(SRC)) {
  const rel = relative(ROOT, file);
  const layer = layerOf(file);
  const rule = RULES[layer];
  if (!rule) {
    violations.push(
      `${rel}: unknown layer "${layer}". Add it to scripts/check-layers.mjs and docs/architecture.md.`,
    );
    continue;
  }
  const isTest = /\.test\.[jt]sx?$/.test(file);
  const code = stripComments(readFileSync(file, 'utf8'));
  const { specs, problems } = findImports(code);
  for (const problem of problems) violations.push(`${rel}: ${problem}`);

  if (layer === 'domain' && !isTest) {
    for (const { re, why } of DOMAIN_FORBIDDEN) {
      const hit = code.match(re);
      if (hit) violations.push(`${rel}: domain ${why} ("${hit[0].trim()}")`);
    }
  }

  for (const spec of specs) {
    if (spec.startsWith('node:')) {
      if (!isTest) violations.push(`${rel}: imports "${spec}" in app code`);
      continue;
    }
    const target = resolveTarget(file, spec);

    if (target) {
      if (!target.startsWith(SRC + sep)) {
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
        const ownFeature = relative(SRC, file).split(sep)[1];
        const parts = relative(SRC, target).split(sep);
        const isIndex =
          parts.length === 2 || (parts.length === 3 && /^index(\.tsx?)?$/.test(parts[2] ?? ''));
        if (parts[1] !== ownFeature && !isIndex) {
          violations.push(
            `${rel}: imports internals of feature "${parts[1]}" ("${spec}"); use its index.ts`,
          );
        }
      }
      continue;
    }

    const exclusive = EXCLUSIVE.find((e) => matchesPackage(spec, e.pkg));
    if (exclusive && exclusive.only !== layer) {
      violations.push(`${rel}: only layer "${exclusive.only}" may import "${spec}"`);
      continue;
    }
    const wrapper = SINGLE_FILE.find((w) => matchesPackage(spec, w.pkg));
    if (wrapper && wrapper.file !== rel) {
      violations.push(`${rel}: only ${wrapper.file} may import "${spec}"`);
      continue;
    }
    const allowed =
      rule.packages.some((pkg) => matchesPackage(spec, pkg)) ||
      (isTest && TEST_PACKAGES.some((pkg) => matchesPackage(spec, pkg)));
    if (!allowed) violations.push(`${rel}: layer "${layer}" may not import package "${spec}"`);
  }
}

// 3. The first route stays lean (architecture.md §9): no module that src/main.tsx loads
// statically may import a folder index such as ~/ui or ~/platform. Through an index, the bundler
// moves whatever lazy screens use from that folder into the entry chunk. Type-only imports are
// erased and allowed.
const ENTRY = join(SRC, 'main.tsx');
const STATIC_VALUE_IMPORT =
  /\b(import|export)\s+(?!type\b)([\s\w{},*$]*?)\bfrom\s*(['"])([^'"\n]+)\3/g;
const TYPE_ONLY_NAME = /^type\s+[\w$]+(?:\s+as\s+[\w$]+)?$/;

function moduleFile(target) {
  for (const candidate of [target, `${target}.ts`, `${target}.tsx`]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return { file: candidate };
  }
  for (const index of ['index.ts', 'index.tsx']) {
    const candidate = join(target, index);
    if (existsSync(candidate)) return { file: candidate, isIndex: true };
  }
  return null;
}

const seen = new Set();
const queue = [ENTRY];
while (queue.length > 0) {
  const file = queue.pop();
  if (seen.has(file)) continue;
  seen.add(file);
  const code = stripComments(readFileSync(file, 'utf8'));
  for (const match of code.matchAll(STATIC_VALUE_IMPORT)) {
    const clause = match[2].trim();
    // `import { type A, type B as C } from` imports only types.
    if (clause.startsWith('{') && clause.endsWith('}')) {
      const names = clause
        .slice(1, -1)
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean);
      if (names.length > 0 && names.every((name) => TYPE_ONLY_NAME.test(name))) continue;
    }
    const target = resolveTarget(file, match[4]);
    const resolved = target && moduleFile(target);
    if (!resolved) continue;
    if (resolved.isIndex) {
      violations.push(
        `${relative(ROOT, file)}: the first route imports the folder index "${match[4]}"; import the module directly`,
      );
    }
    queue.push(resolved.file);
  }
}

if (violations.length > 0) {
  console.error(`Layer check failed (${violations.length}):\n  ${violations.join('\n  ')}`);
  process.exit(1);
}
console.log('Layer check passed.');
