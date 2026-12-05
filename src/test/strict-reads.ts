import { type DiagnosticCapture, type DiagnosticEvent, OBSERVE } from 'solid-js';
import { attribution } from 'solid-js/attribution';
import { afterEach, beforeEach, expect } from 'vitest';

/**
 * Fails each test of the calling file or `describe` block when Solid's dev build warns that a
 * reactive value was read where it cannot update (STRICT_READ_UNTRACKED), such as in an effect
 * callback or a component body. `setup-solid.ts` calls it for every unit and component test.
 */
export function failOnStrictReads(): void {
  failOnWarnings((message) => message.includes('STRICT_READ'));
}

/** Solid's findings about effects that feed other reactive code one pass late. */
const FEEDBACK: readonly DiagnosticEvent['code'][] = [
  'EFFECT_WRITES_OWN_SOURCE',
  'EFFECT_RELAY_TEAR',
];

/**
 * Solid's findings that come from inside a dependency, by the end of the owner path that names
 * them: the scope inside the dependency that ran again. The same finding in Orbit's own code
 * below it has a longer path. The owner path does not name the effect that wrote, so each one
 * also counts only when every signal written has no name (`fromDependency`). Orbit cannot change
 * these; each says why it is harmless.
 */
const UPSTREAM: readonly { code: DiagnosticEvent['code']; ownerEnd: readonly string[] }[] = [
  {
    // Kobalte 2.0.0, createListState: once a picked item closes a menu, the items leave the
    // menu's collection, and an effect clears the focused item it reads. The menu is gone by
    // then, so nothing shows the value before the second pass.
    code: 'EFFECT_WRITES_OWN_SOURCE',
    ownerEnd: ['<MenuRootContext>', 'computed', '<Menu>', 'effect'],
  },
  {
    // Kobalte 2.0.0, createDomCollectionItem: each item of a menu that opens adds itself to the
    // menu's list of items from an effect, one pass after the other. The list settles as the
    // menu opens, before an item can be picked.
    code: 'EFFECT_WRITES_OWN_SOURCE',
    ownerEnd: [
      '<MenuItemBase>',
      '<MenuItemContext>',
      'computed',
      '<Polymorphic>',
      '<Dynamic>',
      '<Anonymous>',
      'computed',
      'effect',
    ],
  },
  {
    // The same list: an item's state, read from the list, is worked out again once the list
    // has the item.
    code: 'EFFECT_RELAY_TEAR',
    ownerEnd: ['<DropdownMenu.Item>', '<MenuItemBase>', 'computed'],
  },
  {
    // Kobalte 2.0.0, FormControlLabel (createTagName): a radio group's label is a span, but it
    // starts as a label and reads its element's tag in an effect, which then drops its `for`
    // attribute. A span ignores `for`, so nothing changes for the learner.
    code: 'EFFECT_WRITES_OWN_SOURCE',
    ownerEnd: [
      '<RadioGroup.Label>',
      '<FormControlLabel>',
      '<Polymorphic>',
      '<Dynamic>',
      '<Anonymous>',
      'computed',
      'effect',
    ],
  },
  {
    // Kobalte 2.0.0, TextFieldRoot: the input hands its element to the field through a ref,
    // which Solid sets in the effect that draws the input. The field's effect that writes the
    // text into the input runs first without the element and does nothing, then again with it.
    // The input shows its text from its own value attribute meanwhile. Seen when a field
    // appears in an update, such as once the stored settings arrive. (`<Kobalte>` is Orbit's
    // name for Kobalte's TextField in TextField.tsx.)
    code: 'EFFECT_RELAY_TEAR',
    ownerEnd: ['<TextField>', '<Kobalte>', 'effect'],
  },
  {
    // Kobalte 2.0.0, NumberFieldRoot: the same ref and effect as TextFieldRoot's above.
    code: 'EFFECT_RELAY_TEAR',
    ownerEnd: ['<NumberField>', 'effect'],
  },
  {
    // Kobalte 2.0.0, ToastRoot: once a closed toast has left the screen, an effect removes it
    // from the toaster's store (`store.toasts`), and the toast list draws again. The toast is
    // gone by then, so the list's first pass shows nothing it should not.
    code: 'EFFECT_RELAY_TEAR',
    ownerEnd: [
      '<Toast.List>',
      '<Polymorphic>',
      '<Dynamic>',
      '<Anonymous>',
      'computed',
      'effect',
      'effect',
    ],
  },
];

const endsWith = (path: readonly string[], end: readonly string[]) =>
  end.length <= path.length && end.every((name, i) => path[path.length - end.length + i] === name);

/**
 * Whether Solid names a written node as it names one declared without a name: "signal" for a
 * signal, and "store.<key>" for a property of a store.
 */
const unnamed = (name: unknown) =>
  name === 'signal' || (typeof name === 'string' && name.startsWith('store.'));

/**
 * Whether every node the finding's effects wrote has no name. The compiler names each signal in
 * Orbit's code after the variable it is declared as (when its options, if any, are written in
 * place); Kobalte comes built, and its signals and stores have none. So an effect of Orbit's that
 * feeds a value a Kobalte part reads is not taken for Kobalte's own.
 */
function fromDependency(event: DiagnosticEvent): boolean {
  const data = event.data ?? {};
  if (event.code === 'EFFECT_RELAY_TEAR') return unnamed(data.wrote);
  const writes = Array.isArray(data.writes) ? (data.writes as { name?: unknown }[]) : [];
  return writes.length > 0 && writes.every((write) => unnamed(write.name));
}

/**
 * Fails each test of the calling file or `describe` block when an effect writes a value that
 * its own inputs read (EFFECT_WRITES_OWN_SOURCE), or passes a value on one update late, so
 * something on screen shows the new value next to an old one (EFFECT_RELAY_TEAR). Solid finds
 * these only while its attribution engine runs, as it does on the dev server; this runs it for
 * each test, without its console log and cost checks. It reads every finding, also those Solid
 * only records (a first tear, or a cycle through several effects) and does not log as a warning.
 * `setup-solid.ts` calls it for every unit and component test.
 */
export function failOnEffectFeedback(): void {
  let release: (() => void) | undefined;
  let capture: DiagnosticCapture | undefined;
  beforeEach(() => {
    if (OBSERVE === undefined) throw new Error('Effect findings need the dev build of Solid.');
    release = attribution.enable({ log: false, checks: false });
    capture = OBSERVE.diagnostics.capture();
  });
  afterEach(() => {
    const events = capture?.stop() ?? [];
    capture = undefined;
    release?.();
    release = undefined;
    const found = events
      .filter(
        (event) =>
          FEEDBACK.includes(event.code) &&
          !UPSTREAM.some(
            (known) =>
              event.code === known.code &&
              endsWith(event.ownerPath ?? [], known.ownerEnd) &&
              fromDependency(event),
          ),
      )
      .map((event) => `${event.code} in ${(event.ownerPath ?? []).join(' › ')}: ${event.message}`);
    expect(found).toEqual([]);
  });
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
