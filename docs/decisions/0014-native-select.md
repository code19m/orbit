# 0014. Use the browser's own select for long lists

- Status: Accepted
- Date: 2026-12-05

## Context

[ADR 0010](0010-css-tokens-kobalte.md) says interactive components take their behaviour and accessibility from Kobalte primitives, styled by us. Settings needs one choice from a long list twice: the device's voices for each accent (often 20 or more names, some long) and a language to add (21 languages).

Kobalte 2 has a Select: a button that opens a listbox in a popover. On a phone, that popover is a small scrolling panel under the field, and the component does typeahead and scroll locking in script. The browser's own `<select>` opens the device's picker instead: a full-height sheet on iOS and Android, a native menu on laptops. Browsers make it accessible by default, with typeahead and the platform's screen-reader support, and it needs no extra code.

## Decision

- A choice from a long list uses the browser's own `<select>`, wrapped as `Select` in `src/ui/`. This amends ADR 0010 for this one control. Everything else in ADR 0010 stands.
- The closed field is fully styled with our tokens: drawn like a text field (white, 12 px corners, 48 px tall, hairline inset that turns navy on focus) with our chevron, `appearance: none`, and a placeholder line in the hint colour. The open list is the device's picker and keeps the platform's look.
- Each option sets its own `selected` state from the value, so the shown choice survives a rebuilt list (voices arrive late on some browsers).
- Short choices (two to four options) stay on Kobalte's SegmentedControl.

## Alternatives considered

- **Kobalte Select:** consistent with ADR 0010, but a worse picker on phones for long lists, and more code and bundle size for the same job.
- **Kobalte Combobox:** typing to filter helps lists of hundreds, not of 20; it also opens the on-screen keyboard on phones.
- **A Sheet with a list of options:** a custom picker that repeats what the device already does well.

## Consequences

- On phones the list is the device's full-height picker, which is easier to use for long lists of voice names.
- The open list cannot be styled; it looks like the platform. The closed field still looks like Orbit.
- `Select` is the one form control in `src/ui/` that does not use Kobalte. (Buttons, icon buttons and chips are plain buttons, which need no primitive.) Its focus ring needs a forced-colours path like the text field's: a transparent outline that the system colours.
- If a future list needs rich rows (icons, two lines), that list needs a Kobalte Select or a Sheet and a new decision.
