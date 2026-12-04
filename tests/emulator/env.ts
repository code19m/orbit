import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach } from 'vitest';

/**
 * Starts a rules test environment against the Firestore emulator (started by `pnpm test:emulator`)
 * and clears data between tests. Returns a getter because the environment is created in beforeAll.
 */
export function useRulesEnv(): () => RulesTestEnvironment {
  let env: RulesTestEnvironment | undefined;

  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: 'demo-orbit',
      firestore: { rules: readFileSync('firestore.rules', 'utf8') },
    });
  });
  beforeEach(async () => {
    await env?.clearFirestore();
  });
  afterAll(async () => {
    await env?.cleanup();
  });

  return () => {
    if (!env) throw new Error('Rules environment is not ready');
    return env;
  };
}

/** Writes the allowlist entry access/{uid}, as the owner would in the console. */
export async function allowlist(env: RulesTestEnvironment, uid: string): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'access', uid), { addedAt: new Date() });
  });
}
