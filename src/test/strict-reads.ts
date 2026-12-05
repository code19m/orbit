import { attribution } from 'solid-js/attribution';
import { afterEach, beforeEach, expect } from 'vitest';

/**
 * Fails each test of the calling file or `describe` block when Solid's dev build warns that a
 * reactive value was read where it cannot update (STRICT_READ_UNTRACKED), such as in an effect
 * callback or a component body.
 */
export function failOnStrictReads(): void {
  failOnWarnings((message) => message.includes('STRICT_READ'));
}

/**
 * Solid's findings that come from inside a dependency, with the owner path that names them.
 * Orbit cannot change them; each says why it is harmless.
 */
const UPSTREAM = [
  {
    code: 'EFFECT_WRITES_OWN_SOURCE',
    // Kobalte 2.0.0, createListState: once a picked item closes a menu, the items leave the
    // menu's collection, and an effect clears the focused item it reads. The menu is gone by
    // then, so nothing shows the value before the second pass.
    owner: '<MenuRootContext> › computed › <Menu> › effect',
  },
] as const;

/**
 * Fails each test of the calling file or `describe` block when an effect writes a value that
 * its own inputs read (EFFECT_WRITES_OWN_SOURCE), or passes a value on one update late, so
 * something on screen shows the new value next to an old one (EFFECT_RELAY_TEAR). Solid finds
 * these only while its attribution engine runs, as it does on the dev server; this runs it for
 * each test, without its console log and cost checks.
 */
export function failOnEffectFeedback(): void {
  let release: (() => void) | undefined;
  beforeEach(() => {
    release = attribution.enable({ log: false, checks: false });
  });
  afterEach(() => {
    release?.();
    release = undefined;
  });
  failOnWarnings(
    (message) =>
      (message.includes('[EFFECT_WRITES_OWN_SOURCE]') || message.includes('[EFFECT_RELAY_TEAR]')) &&
      !UPSTREAM.some(
        (known) => message.includes(`[${known.code}]`) && message.includes(known.owner),
      ),
  );
}

/**
 * Collects the `console.warn` messages that `matches` picks during each test, and fails the
 * test when there are any. It wraps `console.warn` by hand, so a test file that restores its
 * mocks after each test does not clear what it saw. Each test's wrapper keeps the
 * `console.warn` it replaced, so a wrapper that a mock restore puts back never calls itself.
 */
function failOnWarnings(matches: (message: string) => boolean): void {
  let finish: (() => string[]) | undefined;
  beforeEach(() => {
    const warn = console.warn;
    const found: string[] = [];
    console.warn = (...args: unknown[]) => {
      const message = String(args[0]);
      if (matches(message)) found.push(message.split('\n')[0] ?? message);
      warn(...args);
    };
    finish = () => {
      console.warn = warn;
      return found;
    };
  });
  afterEach(() => {
    const found = finish?.() ?? [];
    finish = undefined;
    expect(found).toEqual([]);
  });
}
