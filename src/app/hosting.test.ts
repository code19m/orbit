import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

interface HeaderRule {
  source: string;
  headers: { key: string; value: string }[];
}

const rules: HeaderRule[] = JSON.parse(read('../../firebase.json')).hosting.headers;

/** The rule's content security policies, enforced or report-only, as directive → sources. */
function policies(rule: HeaderRule): Map<string, string[]>[] {
  return rule.headers
    .filter(
      ({ key }) =>
        key === 'Content-Security-Policy' || key === 'Content-Security-Policy-Report-Only',
    )
    .map(
      ({ value }) =>
        new Map(
          value.split(';').map((part) => {
            const [name = '', ...sources] = part.trim().split(/\s+/);
            return [name, sources] as const;
          }),
        ),
    );
}

describe('Content Security Policy', () => {
  it('allows each inline script in index.html by the hash of its exact text', () => {
    const scripts = read('../../index.html').matchAll(
      /<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi,
    );
    const hashes = [...scripts]
      .filter(([, attributes = '']) => !/\bsrc\s*=/i.test(attributes))
      .map(([, , text = '']) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`);
    expect(hashes).not.toHaveLength(0);

    // The app's pages: every path but Firebase's own under /__/. The policy is Report-Only until
    // deploy.md step 10 makes it enforced; check whichever it is.
    const app = rules.find((rule) => rule.source === '!/__/**');
    const limits = (app ? policies(app) : [])
      .map((policy) => policy.get('script-src') ?? policy.get('default-src'))
      .filter((allowed) => allowed !== undefined);
    expect(limits).not.toHaveLength(0);
    for (const allowed of limits) {
      expect(allowed, 'Put the new hash of the script in firebase.json').toEqual(
        expect.arrayContaining(hashes),
      );
    }
  });

  it("leaves Firebase's sign-in pages under /__/ free to run their own scripts", () => {
    // /__/auth/handler and /__/auth/iframe run an inline script and call www.googleapis.com.
    const reachAuthPages = rules.filter(({ source }) => /^(\/?\*\*|\/__)/.test(source));
    expect(reachAuthPages.map(({ source }) => source)).toContain('/__/**');
    const limiting = ['default-src', 'script-src', 'connect-src'];
    for (const policy of reachAuthPages.flatMap(policies)) {
      expect([...policy.keys()].filter((name) => limiting.includes(name))).toEqual([]);
    }
  });
});
