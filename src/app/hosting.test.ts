import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SOURCES } from '~/platform/speech-input/models';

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

/**
 * What the app's pages (every path but Firebase's own under /__/) may load for a directive, once
 * for each policy that limits it. The full policy is Report-Only until deploy.md step 10 makes it
 * enforced; this checks whichever it is.
 */
function limits(directive: string): string[][] {
  const app = rules.find((rule) => rule.source === '!/__/**');
  const found = (app ? policies(app) : [])
    .map((policy) => policy.get(directive) ?? policy.get('default-src'))
    .filter((allowed) => allowed !== undefined);
  expect(found, directive).not.toHaveLength(0);
  return found;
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

    for (const allowed of limits('script-src')) {
      expect(allowed, 'Put the new hash of the script in firebase.json').toEqual(
        expect.arrayContaining(hashes),
      );
    }
  });

  it('lets voice input run its engine and download its models', () => {
    for (const allowed of limits('script-src')) expect(allowed).toContain("'wasm-unsafe-eval'");
    // Hugging Face sends each download on to its file servers under hf.co.
    const from = [...SOURCES.map((source) => new URL(source).origin), 'https://*.hf.co'];
    for (const allowed of limits('connect-src')) {
      expect(allowed).toEqual(expect.arrayContaining(from));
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
