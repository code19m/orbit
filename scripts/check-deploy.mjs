#!/usr/bin/env node
// Refuses to deploy a build that is not set up for a real Firebase project. firebase.json runs
// `pnpm build` and then this script before every Hosting deploy ("predeploy"), so what goes live
// is always a fresh build. The build lists its problems in dist/.vite/deploy-check.json
// (vite.config.ts, deployCheck), by the rules in src/data/config.ts (deployProblems): a missing
// web config value or App Check site key, the emulators, the fake AI, a debug token, or a
// project id other than the one being deployed to.
// Exit code 1 when the build must not go live.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const reportPath = join(ROOT, 'dist', '.vite', 'deploy-check.json');

if (!existsSync(reportPath)) {
  console.error('dist/.vite/deploy-check.json not found. Run `pnpm build` first.');
  process.exit(1);
}

/** @type {{ problems?: unknown }} */
const report = JSON.parse(readFileSync(reportPath, 'utf8'));
if (!Array.isArray(report.problems)) {
  console.error('dist/.vite/deploy-check.json has no list of problems. Run `pnpm build` again.');
  process.exit(1);
}
if (report.problems.length > 0) {
  console.error(
    `This build must not be deployed:\n  ${report.problems.join('\n  ')}\n` +
      'Fix each one (docs/deploy.md, step 8), then deploy again. ' +
      'The deploy builds the app again by itself.',
  );
  process.exit(1);
}
console.log('Deploy check passed.');
