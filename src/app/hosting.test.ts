import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** The headers firebase.json sets on every path ("**"), by name. */
function headersOnEveryPath(): Map<string, string> {
  const config = JSON.parse(read('../../firebase.json'));
  const rule = config.hosting.headers.find((r: { source: string }) => r.source === '**');
  return new Map(rule.headers.map((h: { key: string; value: string }) => [h.key, h.value]));
}

/** The sources a policy allows for scripts: `script-src`, else `default-src`, else null. */
function scriptSources(policy: string): string[] | null {
  const directives = new Map(
    policy.split(';').map((part) => {
      const [name = '', ...values] = part.trim().split(/\s+/);
      return [name, values] as const;
    }),
  );
  return directives.get('script-src') ?? directives.get('default-src') ?? null;
}

describe('Content Security Policy', () => {
  it('allows each inline script in index.html by the hash of its exact text', () => {
    const hashes = [...read('../../index.html').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
      .filter(([, attributes = '']) => !/\bsrc\s*=/.test(attributes))
      .map(([, , text = '']) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`);
    expect(hashes).not.toHaveLength(0);

    // The policy is Report-Only until deploy.md step 10 makes it enforced; check whichever it is.
    const headers = headersOnEveryPath();
    const limits = ['Content-Security-Policy', 'Content-Security-Policy-Report-Only']
      .map((name) => headers.get(name))
      .map((policy) => (policy === undefined ? null : scriptSources(policy)))
      .filter((allowed) => allowed !== null);
    expect(limits).not.toHaveLength(0);
    for (const allowed of limits) {
      expect(allowed, 'Put the new hash of the script in firebase.json').toEqual(
        expect.arrayContaining(hashes),
      );
    }
  });
});
