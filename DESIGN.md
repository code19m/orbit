---
name: Orbit
description: A calm study tool. Items circle back to you, a little further out each time.
colors:
  accent: "#0e2a47"
  accent-dark: "#b8c9da"
  on-accent: "#ffffff"
  accent-soft: "#d6e2ee"
  accent-soft-dark: "#33465a"
  shell: "#0e2a47"
  shell-dark: "#16202a"
  on-shell: "#ffffff"
  bg: "#eff1f0"
  bg-dark: "#1c2530"
  surface: "#ffffff"
  surface-dark: "#252f3b"
  surface-2: "#e2e6e5"
  surface-2-dark: "#2e3946"
  ink: "#0f1c2b"
  ink-dark: "#dde3e8"
  ink-2: "#4b5866"
  ink-2-dark: "#a3aeb9"
  border: "#d5dad8"
  border-dark: "#34404d"
  danger: "#c4232b"
  danger-dark: "#f08a8a"
typography:
  display:
    fontFamily: "Golos Text, system-ui, sans-serif"
    fontSize: "2.375rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.015em"
  headline:
    fontFamily: "Golos Text, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 650
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Golos Text, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 650
    lineHeight: 1.3
  body:
    fontFamily: "Golos Text, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Golos Text, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.3
  ipa:
    fontFamily: "Noto Sans, Golos Text, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
rounded:
  sm: "8px"
  md: "10px"
  lg: "12px"
  xl: "16px"
  sheet: "20px"
  full: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
  "12": "48px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.lg}"
    height: "52px"
    padding: "0 20px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    height: "52px"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    height: "36px"
    padding: "0 14px"
  chip-pressed:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
  text-field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    height: "48px"
  surface:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.xl}"
    padding: "16px"
  sheet:
    backgroundColor: "{colors.bg}"
    rounded: "{rounded.sheet}"
---

# Design System: Orbit

The code is the source of truth: [`src/styles/tokens.css`](src/styles/tokens.css) holds every value and [`src/ui/`](src/ui/) holds every component. This file explains how to use them. The frontmatter mirrors the tokens; `-dark` keys are the Evening theme. If a value here and in `tokens.css` differ, `tokens.css` wins, and this file must be fixed in the same change.

To see every component, run `pnpm dev` and open `/?gallery` (development builds only).

## Overview

**Creative North Star: "The Quiet Metro"**

Orbit looks like a well-run city transit system: one deep navy line colour, clear stops, calm signage, and nothing that shouts. Study is a ride. Each card is a stop on a route line, and the line fills as you go. The interface stays out of the way so the learner can think about the word, not the app.

The palette is warm grey stone ("Marble") by day and a soft blue-grey ("Evening") at night, with a single accent. Density is relaxed on phones (large targets, one action per screen) and a little tighter on the laptop. Motion is short and purposeful: things slide in from where they come from and settle without bounce on close.

**Key Characteristics:**

- One accent colour (navy by day, pale steel by night). No second brand colour.
- Quiet surfaces: a tonal step and a faint resting shadow; only floating layers lift.
- A navy shell (header, tab bar) frames the warm content area.
- The route line is the signature element.
- Every animation has a reduced-motion path.

## Colors

A cool-warm neutral stone palette with one deep navy accent, mirrored into a dim blue-grey night theme with `light-dark()`.

### Primary

- **Metro Navy** (accent): the one action colour. Primary buttons, pressed chips, focus rings, the filled part of the route line, badges. In Evening it becomes **Pale Steel**, so it stays readable on a dark background.
- **Soft Navy Wash** (accent-soft): selected rows, the AI-working shimmer, gentle highlights. Never used for text.

### Neutral

- **Marble** (bg): the page. In Evening, **Night Slate**.
- **White Card** (surface): containers, fields, secondary buttons.
- **Grey Stone** (surface-2): hover fills, inactive tracks, chips on hover.
- **Ink** (ink), **Muted Ink** (ink-2), **Faint Ink** (ink-3): text, from main to supporting. All meet WCAG AA on bg and surface.
- **Hairline** (border): 1 px inset outlines on fields, chips and secondary buttons.
- **Shell** (shell, on-shell, on-shell-2, shell-line, shell-fill, shell-hover): the navy frame and the text and controls on it.

### Signal

- **Stop Red** (danger): destructive actions and field errors only. Never for "you are behind" messages.

### Named Rules

**The One Line Rule.** Only the accent carries meaning. If two things on a screen both use the accent, one of them is wrong.

**The No-Guilt Rule.** Red means "this action deletes" or "this field is invalid". It never marks missed days, overdue cards or a low score.

## Typography

**UI Font:** Golos Text (variable, Latin and Cyrillic), with system-ui as fallback.
**IPA Font:** Noto Sans, for phonetic symbols (ə, ʃ, θ, ˈ, ː), which Golos does not cover.

**Character:** Golos is a modern grotesque made for public signage, which suits the metro idea and reads well for non-native readers. It covers Russian and Uzbek Cyrillic, so translations match the UI.

### Hierarchy

- **Display** (700, 38 px, 1.15): the word on a practice card. One per screen.
- **Headline** (650, 28 px, 1.15): screen titles on desktop and large numbers in summaries.
- **Title** (650, 20 px, 1.3): section titles, sheet titles (18 px "lead").
- **Body** (400, 16 px, 1.45): all reading text; 40 rem (about 70 characters) maximum line length.
- **Small / Meta / Caption** (14, 13, 12 px): supporting text, counts, timestamps. Numbers use tabular figures (`.tabular`).
- **Field text** is always 16 px, so iOS and Android do not zoom on focus.

### Named Rules

**The Plain Words Rule.** Copy follows PRODUCT.md: short sentences, no exclamation marks, no emoji. Type size never compensates for unclear words.

## Layout

- **Spacing** is a 4 px grid (`--space-*`). Use the tokens; half-steps (2, 6, 10, 14 px) exist for optical fixes inside components.
- **Phone:** a navy header (56 px) on top, content in the middle, a navy tab bar (72 px) at the bottom, each padded by the safe-area insets. Content padding is 16 px at the sides.
- **Laptop:** a 240 px sidebar on the left replaces the tab bar. Content is centred, at most 72 rem wide; reading columns at most 40 rem.
- **Sheets** fill the phone width from the bottom, and become a centred 35 rem dialog on wider screens.
- **Targets** are at least 44 × 44 px. Small visual controls (compact icon buttons) extend their hit area to 44 px.

## Elevation & Depth

Two heights only. Resting containers sit on the page through tone (white card on marble) plus a faint card shadow. Things that float above the page and will go away get a deeper shadow.

### Shadow Vocabulary

- **Card** (`--shadow-card`): resting surfaces, and the sliding indicator in a segmented control.
- **Raised** (`--shadow-raised`): sheets, menus and toasts.

### Named Rules

**The Two Heights Rule.** Use the card shadow for what stays and the raised shadow for what will go away. Never invent a third.

## Shapes

Soft rectangles. Controls use 12 px corners (buttons, fields), containers 16 px, sheets 20 px on their top edge. Pills (`--radius-full`) are for chips, badges and the route-line stops. Outlines are 1 px insets drawn with `box-shadow`, so they never change a control's size.

## Components

All components live in `src/ui/` and are product-agnostic. Kobalte provides behaviour and ARIA for the interactive ones (dialog, menu, switch, segmented control, text field, number field for the stepper, collapsible, toast). Buttons, icon buttons and chips are plain buttons, which need no primitive. Select is the browser's own select instead of Kobalte's ([ADR 0014](docs/decisions/0014-native-select.md)).

### Buttons

- **Shape:** 12 px corners; large 52 px, medium 44 px, small 36 px (10 px corners, with an invisible extension to a 44 px hit area). A large button has 12 px of side padding on screens narrower than 360 px (22.5 rem) and 20 px from there, so two side by side, such as **Forgot** and **Remembered**, keep their whole labels down to 320 px. With 20 px they need about 340 px; the 12 px also covers phones from 340 to 359 px wide, on purpose, to leave room for differences in font rendering.
- **Primary:** navy fill, white label. One per screen.
- **Secondary:** white with a hairline outline. **Ghost:** text only. **Danger:** red, for deletes. **Shell:** for the navy frame.
- **Hover / press:** colour shift on hover (150 ms); press scales to 0.98. Hover styles apply only where the pointer can hover (`@media (hover: hover)`): on a touch screen, a tapped control would keep them.
- **Busy:** keeps its label (for screen readers), adds `aria-busy`, ignores presses, and shows a slow shimmer sweep. It uses `aria-disabled`, not `disabled`, so keyboard focus stays on it.
- Buttons default to `type="button"`, so they never submit a form by accident.

### Icon buttons

Always have a text label (`aria-label` and tooltip title). Variants: ghost, shell, soft, danger, and recording (the microphone while it listens).

### Chips

- **Style:** pill, 36 px, outlined with a hairline and no fill; an invisible extension gives a 44 px hit area.
- **Toggle chips** (filters) set `aria-pressed` and turn navy when pressed. **Action chips** (suggestions) have no pressed state.
- Group chips in `ChipRow`, which gives the group a name for screen readers. On phones a row can scroll sideways. It then reaches the edges of its container: it takes the container's side padding as its own (16 px; a container with other padding sets `--chip-row-bleed`), and chips fade as they pass under it, so a cut chip shows that the row goes on.
- On phones, several rows of filter chips wait behind a **Filters** button beside the search (a disclosure, with a `Badge` for how many are chosen), so the content starts right under the search. Wider screens show the rows and no button.

### Surfaces and lists

- **Surface:** white, 16 px corners, 16 px padding, card shadow.
- **List rows** are full-width links or buttons inside a surface, at least 60 px tall, with an icon, a label, a detail and a chevron.
- **Badge:** a navy pill count. The number is hidden from screen readers and replaced by a full label ("3 new").

### Inputs / Fields

- **Style:** white, 12 px corners, 48 px tall, 1 px hairline inset.
- **Focus:** the inset grows to 2 px navy. With forced colours (Windows contrast themes), which drop shadows, a transparent outline shows in the system's colour instead.
- **Error:** the inset turns red, the field is marked invalid, and the message replaces the hint below it. The message is announced when it shows, except for checks run as the learner types (the card editor, `announceError={false}`), which would talk over the typing: there the field has the message as its description, so a screen reader reads it with the field.
- **Trailing slot:** for the microphone button that every text field offers.

### List editor

A list the learner edits, such as a card's examples. Each entry has its name ("Example 2") in small grey type, with compact **Move up**, **Move down** and **Remove** icon buttons on the same line, and its fields below; a hairline separates entries. **Add** is a small ghost button after the last entry. Remove hides at the fewest entries a list allows, and Add at the most. Each entry is a group named after it, so its fields read as "Example 2". An entry keeps its fields while it moves, and focus follows it: after a move, focus stays on the entry; after Remove, it goes to the entry that took its place (to its first field once the list is at its fewest and Remove is gone), else to Add; after Add, into the new entry's first field.

### Segmented control

Two to four short options of equal width, each 44 px tall, with a white sliding indicator. Use it for small, visible choices (US or UK accent, theme). A label wraps inside its segment; with larger text or wider spacing, a word too long for its segment breaks instead of running into the next one. The indicator slides only to an option the learner picks. It is placed at once when the page opens, when the control resizes, or when the value changes from elsewhere. With reduced motion it moves at once.

### Select

One choice from a long list, such as the device's voices or a language to add. It is the browser's own select ([ADR 0014](docs/decisions/0014-native-select.md)), drawn like a text field (white, 12 px corners, 48 px, hairline inset, navy on focus) with a chevron. Its list is the device's own picker: on phones that is a full-height sheet, easier than a popover for long lists. A placeholder line ("Choose a language") reads as a hint and cannot be chosen. The shown choice stays when the list is rebuilt, such as when the device's voices arrive.

### Stepper

A number within a small range, changed one step at a time (memory targets, speech speed): the label and a one-line description on the left, and − value + on the grey stone track of the segmented control on the right. The value is a spin button (Kobalte's number field): Up and Down arrows step, Page Up and Page Down take ten steps, Home and End jump to the ends, and screen readers hear the formatted value ("85%"). A typed value also works; it counts once it is whole and within the range, and leaving the field keeps it within the range; an empty field or a value off the grid gives way to the stored value. Page Up and Page Down count from the value, not from the minimum. The mouse wheel does not change it, so scrolling the page never changes a setting. Numbers read as the English copy writes them, whatever the device's language. The − and + buttons are for the pointer, so they stay out of the Tab order and return focus to the value.

### Switch

An on/off setting. The whole row, including the label, is the hit area.

### Sheet

The one modal. On phones it slides up from the bottom (400 ms in, 350 ms out). On wider screens it is a centred dialog that fades and scales in (250 ms) and out (150 ms). Focus moves inside, Tab stays inside, and Escape or a tap outside closes it. On close, focus returns at once to the control that opened it, and the closing sheet ignores input while its exit animation plays. It leaves the page when that animation ends, or at the latest after the longest motion token (`--duration-very-slow`), so an animation that runs too long, or one a hidden tab paused, never keeps a closed sheet on the page. A sheet that closes before focus has moved inside takes no focus. A sticky footer holds the main action or the chat composer. A sheet with only text (`textOnly`) lets Tab reach its body, a region named by the title, so the keyboard can scroll it.

### Menu

A dropdown of actions from an icon button. Destructive items are red; put them last. It opens with a short scale and fade and closes at once.

### Toast

One short sentence at the bottom (above the tab bar on phones), with at most one action, usually Undo. Toasts announce politely (`aria-live="polite"`) and never take focus. Their region is named "Notifications". 4 s, or 6 s with an action. At most two at once: a third takes the place of the oldest, so toasts never queue. They rise in and leave at once.

Nothing pauses a toast. Moving over it, touching it, or coming back to the page starts its time again. When the time is up it leaves, unless the keyboard's focus is on it.

A toast never covers a screen's bottom bar, and keeps 12 px from it: when the screen has one that comes within 12 px of the toasts' usual place, toasts sit 12 px above it, on phones and laptops. A bar that ends higher, such as Practice's actions under a short card on a laptop, leaves the toasts there: lifted above it, they would cover the card. They move up at once when a bar comes or grows, so they never pass over it, and glide down (250 ms, `--ease-smooth-out`) when a bar goes or gets shorter. When toasts that stood above such a higher bar no longer reach it, as when one of two goes, they move back below it at once, for the same reason. When scrolling or the page's layout moves the bar, as when it rises off its edge at the end of the page, they follow it at once. With reduced motion they always move at once. The lift is a `translate` above the usual place, so the move needs no layout.

### Bottom bar

The bar of actions at the bottom of a screen, such as Approve or the grade buttons: `BottomBar`. The screen places and styles it, usually sticky above the tab bar or the window's edge; on laptops Practice puts it right under the card instead. While a sticky bar sits at its sticky edge, with content scrolling under it, it has `data-stuck`: on laptops Practice shows the bar's hairline only then, as under the card nothing scrolls under it. It tells the toasts how high it reaches, so they show above it when it reaches their place (Toast). With two bars at once, as while one screen replaces another, the higher one counts.

### Banner and empty state

- **Banner:** a calm full-width notice (update ready, no connection). It slides in and stays until resolved.
- **Empty state:** a short title, one sentence and one action. Never apologetic, never guilt.

### Shimmer and skeleton

The AI-working state. **ShimmerText** sweeps a soft highlight across a status line ("Writing down what you said"). It is a polite live region, except in a list of rows that each show it: there one status for the whole list speaks for them (`live={false}` on the rows), as a region per row would talk over the others. **Skeleton** bars hold the shape of content that is coming. With reduced motion, both are static.

### Change highlight

A part of a card that the AI just changed (Ask the AI, **Change the card**) gets a soft wash of `--color-highlight`, drawn with a shadow that reaches a little past the text, so nothing moves. It fades in (400 ms; a short fade with reduced motion), screen readers hear "Changed:" before the part, and it stays until the learner's next edit. A part that the next change marks again is drawn again, so it fades in again; an open disclosure stays open.

### Route line (signature)

A horizontal metro line for a practice session. Each card is a stop: passed stops are filled navy, the current stop has a navy ring that grows in, the stops ahead are hollow. The navy line fills behind them as you go. Above 16 stops the dots become smaller. Above 20 they would touch on a phone, so only the two ends and the current stop are drawn, and the current stop travels along the line. Screen readers get one summary label ("Card 8 of 11") instead of the dots.

The stops up to the end are the cards that were due when the session started. Practice goes on after them, so then the line has no end: one more stop always waits ahead, and the count says "Card 12" instead of "11 of 11".

## Motion

Motion tokens follow the transitions.dev scale (see the `transitions-dev` and `transitions-polish` skills).

- **Opens take the longer token, closes the shorter one.** The desktop dialog opens in 250 ms and closes in 150 ms; the phone sheet opens in 400 ms and closes in 350 ms.
- **Some things close at once.** Kobalte 2 removes menus, toasts and disclosure content as soon as they close, so they animate only in. Only the sheet keeps its content for an exit animation.
- **Surfaces use `--ease-smooth-out`.** Bounce is for small entrances only (a badge appearing), never for a close.
- **Hover-in is 150 ms**; press feedback is a 0.98 scale.
- **Stagger** lists by 40 ms per item, for the first few items only.
- **Reduced motion:** the tokens themselves change (distances and blur become 0, scales become 1, durations at most 150 ms), so state changes become short fades. Shimmers stop, and the disclosure fades instead of growing. Components must use the tokens for this to work.

## Do's and Don'ts

### Do:

- **Do** use only the tokens in `tokens.css` for colour, size, space, radius and duration.
- **Do** keep one primary button per screen.
- **Do** give every icon-only control a text label.
- **Do** keep field text at 16 px.
- **Do** test both themes and reduced motion for every new component.
- **Do** put hover styles inside `@media (hover: hover)`.

### Don't:

- **Don't** add a second accent colour, gradients or decorative illustrations.
- **Don't** put shadows on resting content.
- **Don't** use red, counters or streaks to signal that the learner is behind.
- **Don't** leave a browser-default element unstyled.
- **Don't** animate layout properties (width, height, top) when a transform or opacity does the job; the accordion's height animation is the one exception.
