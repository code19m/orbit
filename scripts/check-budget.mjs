#!/usr/bin/env node
// Checks the performance budgets in docs/architecture.md §9, reading Vite's build manifest
// (build.manifest in vite.config.ts) rather than parsing HTML. Sizes are gzipped.
//
// - First route: the HTML entry chunk plus every chunk it imports statically (lazy routes are
//   dynamic imports and are not counted) stays at or under 150 KB. It also fails when a
//   first-route chunk contains a package that only later screens need, read from the chunk's
//   source map: Firebase loads after the first paint, and valibot and ts-fsrs come with the
//   screens that use them.
// - Sign-in gate: what the gate adds on top of the first route (its static import graph) stays
//   at or under its own budget, because signed-out learners load it too. It must not contain a
//   screen that the route table loads lazily: a static import of that screen's feature from the
//   signed-in frame would merge the screen into the gate, and the route would stop being lazy.
// - Screens: a screen must not contain another lazily loaded screen, or opening one waits for
//   the code of both. What two screens share belongs in a smaller feature.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const BUDGET_KB = 150;
const GATE_BUDGET_KB = 260;
/** Packages that must stay out of the first route. */
const LATER_PACKAGES = ['firebase', '@firebase', 'valibot', 'ts-fsrs'];
const GATE = 'src/app/Gate.tsx';
/**
 * Route screens whose feature the gate holds on purpose: the capture sheet opens from every
 * screen, so `~/features/capture` is part of the signed-in frame.
 */
const IN_GATE_ON_PURPOSE = ['capture'];
/**
 * Screens that hold another screen's feature on purpose: Today counts the deck with
 * `~/features/practice`, and starting it is Today's main action.
 */
const IN_SCREEN_ON_PURPOSE = { today: ['practice'] };
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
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
if (!manifest[GATE]) {
  console.error(`The build manifest has no chunk for ${GATE}, so the gate was not measured.`);
  process.exit(1);
}

/** The chunks `keys` load: themselves and everything they import statically. */
const closure = (keys) => {
  const seen = new Set();
  const visit = (key) => {
    if (seen.has(key) || !manifest[key]) return;
    seen.add(key);
    for (const child of manifest[key].imports ?? []) visit(child);
  };
  for (const key of keys) visit(key);
  return seen;
};

/** The gzipped size of the JavaScript chunks among `keys`, and the sources their maps list. */
const measure = (keys) => {
  let bytes = 0;
  const rows = [];
  const sources = [];
  const unmapped = [];
  for (const key of keys) {
    const file = manifest[key].file;
    if (!file.endsWith('.js')) continue;
    const size = gzipSync(readFileSync(join(DIST, file)), { level: 9 }).length;
    bytes += size;
    rows.push(`  ${(size / 1024).toFixed(1).padStart(7)} KB  ${file}`);
    const mapPath = join(DIST, `${file}.map`);
    if (existsSync(mapPath)) {
      sources.push(...(JSON.parse(readFileSync(mapPath, 'utf8')).sources ?? []));
    } else {
      unmapped.push(file);
    }
  }
  return { kb: bytes / 1024, rows, sources, unmapped };
};

const firstKeys = closure(entries);
const first = measure(firstKeys);
const gateKeys = closure([GATE]);
const gate = measure([...gateKeys].filter((key) => !firstKeys.has(key)));

const routeTable = readFileSync(join(ROOT, 'src', 'app', 'routes.ts'), 'utf8');
const lazyScreens = [...routeTable.matchAll(/import\('~\/features\/([\w-]+)'\)/g)]
  .map((match) => match[1])
  .filter((name, index, names) => names.indexOf(name) === index);
const entryOf = (name) => `src/features/${name}/index.ts`;
/**
 * What each screen adds when it opens, on top of the first route and the gate. A screen that
 * one of these or another screen holds has no entry of its own: it is checked as part of them.
 */
const screens = lazyScreens
  .filter((name) => manifest[entryOf(name)])
  .map((name) => {
    const keys = [...closure([entryOf(name)])];
    return {
      name,
      ...measure(keys.filter((key) => !firstKeys.has(key) && !gateKeys.has(key))),
    };
  });

console.log(
  `First-route JavaScript (gzipped):\n${first.rows.join('\n')}\n` +
    `  ${first.kb.toFixed(1).padStart(7)} KB  total (budget ${BUDGET_KB} KB)\n` +
    `Sign-in gate JavaScript on top of the first route (gzipped):\n${gate.rows.join('\n')}\n` +
    `  ${gate.kb.toFixed(1).padStart(7)} KB  total (budget ${GATE_BUDGET_KB} KB)\n` +
    `Each screen on top of both (gzipped):\n` +
    screens.map(({ name, kb }) => `  ${kb.toFixed(1).padStart(7)} KB  ${name}`).join('\n'),
);

const problems = [];
if (first.kb > BUDGET_KB) {
  problems.push(`The first route is over budget by ${(first.kb - BUDGET_KB).toFixed(1)} KB.`);
}
if (gate.kb > GATE_BUDGET_KB) {
  problems.push(
    `The sign-in gate is over budget by ${(gate.kb - GATE_BUDGET_KB).toFixed(1)} KB. ` +
      'Look for a static import from the signed-in frame that pulls in a screen or a large package.',
  );
}
const unmapped = [
  ...new Set([
    ...first.unmapped,
    ...gate.unmapped,
    ...screens.flatMap((screen) => screen.unmapped),
  ]),
];
if (unmapped.length > 0) {
  problems.push(
    `No source map for ${unmapped.join(', ')}, so its contents cannot be checked. ` +
      'Keep build.sourcemap on in vite.config.ts.',
  );
}
const misplaced = LATER_PACKAGES.filter((name) =>
  first.sources.some((source) => source.includes(`/node_modules/${name}/`)),
);
if (misplaced.length > 0) {
  problems.push(
    `The first route contains ${misplaced.join(', ')}, which only later screens need. ` +
      'Look for a static import that pulls it in, or a change to "sideEffects" in package.json.',
  );
}
if (lazyScreens.length === 0) {
  problems.push('Found no lazy screen in src/app/routes.ts, so the gate was not checked for one.');
}
/** The lazy screens whose code is among `sources`, except those `onPurpose`. */
const screensIn = (sources, onPurpose) =>
  lazyScreens.filter(
    (name) =>
      !onPurpose.includes(name) &&
      sources.some((source) => source.includes(`/src/features/${name}/`)),
  );
const inGate = screensIn(gate.sources, IN_GATE_ON_PURPOSE);
if (inGate.length > 0) {
  problems.push(
    `The sign-in gate contains the ${inGate.join(', ')} screen code, which the routes load lazily. ` +
      'Import what the signed-in frame needs from a smaller feature (as LibraryProvider comes ' +
      'from ~/features/library-session), so the screen stays its own chunk.',
  );
}
const heldOnPurpose = [...IN_GATE_ON_PURPOSE, ...Object.values(IN_SCREEN_ON_PURPOSE).flat()];
for (const name of lazyScreens) {
  if (!manifest[entryOf(name)] && !heldOnPurpose.includes(name)) {
    problems.push(`The build manifest has no entry for the ${name} screen, so it was not checked.`);
  }
}
for (const { name, sources } of screens) {
  const others = screensIn(sources, [name, ...(IN_SCREEN_ON_PURPOSE[name] ?? [])]);
  if (others.length > 0) {
    problems.push(
      `The ${name} screen loads the ${others.join(', ')} screen code too. Move what they share ` +
        'to a smaller feature, as ~/features/item-row holds the Inbox rows that Today shows.',
    );
  }
}
if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
