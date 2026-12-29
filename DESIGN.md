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
  well: "#f4f6f5"
  well-dark: "#202a35"
  raised: "#ffffff"
  raised-dark: "#465567"
  ink: "#0f1c2b"
  ink-dark: "#dde3e8"
  ink-2: "#4b5866"
  ink-2-dark: "#a3aeb9"
  border: "#d5dad8"
  border-dark: "#34404d"
  danger: "#c4232b"
  danger-dark: "#f08a8a"
  brand: "#0e2a47"
  brand-planet: "#ffbe45"
  brand-ring: "#ffffff"
typography:
  display:
    fontFamily: "Golos Text, system-ui, sans-serif"
    fontSize: "clamp(2.125rem, 1.75rem + 1.2vw, 2.75rem)"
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
  tile:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.md}"
    size: "40px"
  tag:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.sm}"
    height: "24px"
    padding: "0 8px"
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

The palette is warm grey stone ("Marble") by day and a soft blue-grey ("Evening") at night, with a single accent. Density is relaxed on phones (large targets, one action per screen); wider screens show more at once instead of making it bigger. Motion is short and purposeful: things slide in from where they come from and settle without bounce on close.

**Key Characteristics:**

- One accent colour (navy by day, pale steel by night). The logo's amber stays in the logo.
- Quiet surfaces: a tonal step and a faint resting shadow; only floating layers lift.
- A navy shell (header and tab bar on phones, a rail or a sidebar beside the page on wider screens) frames the warm content area.
- Values with short labels instead of sentences; help waits behind what it explains.
- The route line is the signature element.
- Every animation has a reduced-motion path.

## Colors

A cool-warm neutral stone palette with one deep navy accent, mirrored into a dim blue-grey night theme with `light-dark()`.

### Primary

- **Metro Navy** (accent): the one action colour. Primary buttons, pressed chips, focus rings, the filled part of the route line, badges. In Evening it becomes **Pale Steel**, so it stays readable on a dark background.
- **Soft Navy Wash** (accent-soft): the tile and the tag of something that waits for the learner, and soft buttons. Never used for text.

### Neutral

- **Marble** (bg): the page. In Evening, **Night Slate**.
- **White Card** (surface): containers, fields, secondary buttons.
- **Grey Stone** (surface-2): hover fills, inactive tracks, chips on hover, quiet tiles and tags.
- **Well** (well): a quiet box inside a card, and a row under the pointer.
- **Raised** (raised): the chosen segment on its track. White by day; in Evening lighter than the track, as a shadow alone does not show there.
- **Ink** (ink), **Muted Ink** (ink-2), **Faint Ink** (ink-3): text, from main to supporting. All meet WCAG AA on bg and surface.
- **Hairline** (border): 1 px inset outlines on fields, chips and secondary buttons.
- **Shell** (shell, on-shell, on-shell-2, shell-line, shell-fill, shell-hover): the navy frame and the text and controls on it.

### Signal

- **Stop Red** (danger): destructive actions and field errors only. Never for "you are behind" messages.

### Brand

- **Brand** (brand, brand-planet, brand-ring): the app icon's own navy, amber and white. They are the same in both themes and only the logo uses them.

### Named Rules

**The One Line Rule.** Only the accent carries meaning. If two things on a screen both use the accent, one of them is wrong.

**The No-Guilt Rule.** Red means "this action deletes" or "this field is invalid". It never marks missed days, overdue cards or a low score.

## Typography

**UI Font:** Golos Text (variable, Latin and Cyrillic), with system-ui as fallback.
**IPA Font:** Noto Sans, for phonetic symbols (ə, ʃ, θ, ˈ, ː), which Golos does not cover.

**Character:** Golos is a modern grotesque made for public signage, which suits the metro idea and reads well for non-native readers. It covers Russian and Uzbek Cyrillic, so translations match the UI.

### Hierarchy

- **Display** (700, 34 px on phones to 44 px on wide screens, 1.15): the word on a card at least 32 rem wide, and the numbers in Stats.
- **Headline** (650, 28 px, 1.15): screen titles from tablets up, and the word on a narrower card.
- **Title** (650, 20 px, 1.3): the phone header, a question on its card, an empty state. Sheet titles and the group titles in Settings are 18 px ("lead"), and Panel titles 16 px.
- **Body** (400, 16 px, 1.45): all reading text, on lines of at most 40 rem (about 80 characters).
- **Small / Meta / Caption** (14, 13, 12 px): supporting text, counts, timestamps. Numbers use tabular figures (`.tabular`).
- **Field text** is always 16 px, so iOS and Android do not zoom on focus.

### Named Rules

**The Plain Words Rule.** Copy follows PRODUCT.md: short sentences, no exclamation marks, no emoji. Type size never compensates for unclear words.

**The Quiet Screen Rule.** Show data, not prose: a value with a short label. A heading is a noun; a button is a verb and its object. No intros, subtitles or captions: if the screen shows it, a sentence about it is noise. Help appears when it is needed: behind an info button (Hint), under a field in error, in a confirmation that names what will happen, in a toast with Undo.

## Layout

- **Spacing** is a 4 px grid (`--space-*`). Use the tokens; half-steps (2, 6, 10, 14 px) exist for optical fixes inside components.
- **One column on phones, more beside it on wider screens.** The content is the same at every size; only its place changes. Each step uses the names in `tokens.css` (`--page-gutter`, `--page-gap`, `--page-head`, `--page-end`, `--panel-padding`, `--width-aside`), so a screen does not set sizes of its own.

  | From | Navigation | Page |
  |---|---|---|
  | 0 | A navy header (56 px) on top and a navy tab bar (72 px) at the bottom | One column with 16 px gutters. Actions stick above the tab bar |
  | 40 rem: tablets | A navy rail (88 px) on the left with icons over short labels. The title is on the page, above the content | 24 px gutters. Sheets become dialogs, and the practice card gets a size it keeps |
  | 64 rem: small laptops, tablets on their side | The rail | Two columns (`Columns`): the content, and an aside of 20 rem beside it that stays in view: filters, or the choices and actions for the card |
  | 80 rem: laptops | A sidebar (240 px): names beside the icons, Capture with its key, the account | 32 px gutters |
  | 100 rem: large screens | The sidebar | Wider gaps and an aside of 24 rem |

- **Lines stay readable on large screens.** The page is at most 80 rem wide and centred; reading text at most 40 rem, a settings card 46 rem, a practice card 46 rem.
- **A component looks at its own room, not at the window's.** `Rows` puts its values in columns from 38 rem of its own width, and `Fields` puts a control at the end of its label's line from 32 rem (container queries). So both work in a page, a side column or a dialog.
- **Nothing covers the focus.** A control scrolled into view for focus stops clear of the header, the tab bar and a bar of actions (`--nav-top`, `--nav-bottom` and the bar's height as `scroll-padding`; WCAG 2.4.11).
- **Sheets** fill the phone width from the bottom, and become a centred 35 rem dialog from tablets up (56 rem for two columns).
- **A short window** (up to 32 rem high: a phone held sideways, a laptop's page zoomed in) keeps what the learner needs: the rail leaves out the logo and the account so that Capture and the four links fit, and a dialog takes almost all of the height.
- **Targets** are at least 44 × 44 px. Small visual controls (compact icon buttons) extend their hit area to 44 px.

## Elevation & Depth

Two heights only. Resting containers sit on the page through tone (white card on marble) plus a faint card shadow. Things that float above the page and will go away get a deeper shadow.

### Shadow Vocabulary

- **Card** (`--shadow-card`): resting surfaces, and the sliding indicator in a segmented control. A hairline ring gives a card a clear edge on marble.
- **Raised** (`--shadow-raised`): sheets, menus, hints and toasts. In Evening it has a light hairline ring too, as a shadow hardly shows on a dark page.

### Named Rules

**The Two Heights Rule.** Use the card shadow for what stays and the raised shadow for what will go away. Never invent a third.

## Shapes

Soft rectangles. Controls use 12 px corners (buttons, fields), containers 16 px, sheets 20 px on their top edge, tiles 10 px and tags 8 px. Pills (`--radius-full`) are for what can be pressed or counted (chips, badges, the route-line stops) and for a word's register beside it ("formal"). Outlines are 1 px insets drawn with `box-shadow`, so they never change a control's size.

## Logo

A planet with its ring: an amber disc in a tilted white ring, on navy.

- `public/favicon.svg` is the source, on its navy tile with rounded corners. `pnpm icons` draws the PNG icons from it; `Logo` (`src/features/auth`) draws the same shapes in the app, and a test compares the two.
- On the navy shell the mark stands without its tile, with the planet centred over the icons below it. On the page (sign-in) and in a contrast theme it keeps the tile.
- It works from 16 px up. It is never recoloured, stretched, outlined or animated, and the name Orbit stands beside it, except on the rail and in the browser's tab.
- A new mark gets new file names for the icons in the manifest: Chrome looks for a new icon only when the icon's address changes, and then asks before it replaces the old one.

## Components

All components live in `src/ui/` and are product-agnostic. Kobalte provides behaviour and ARIA for the interactive ones (dialog, menu, popover for the hint, switch, segmented control, text field, number field for the stepper, collapsible, toast). Buttons, icon buttons and chips are plain buttons, which need no primitive. Select is the browser's own select instead of Kobalte's ([ADR 0014](docs/decisions/0014-native-select.md)).

### Buttons

- **Shape:** 12 px corners; large 52 px, medium 44 px, small 36 px (10 px corners, with an invisible extension to a 44 px hit area). A large button has 12 px of side padding on screens narrower than 360 px (22.5 rem) and 20 px from there, so two side by side, such as **Forgot** and **Remembered**, keep their whole labels down to 320 px. With 20 px they need about 340 px; the 12 px also covers phones from 340 to 359 px wide, on purpose, to leave room for differences in font rendering.
- **Primary:** navy fill, white label. One per screen.
- **Secondary:** white with a hairline outline. **Ghost:** text only. **Danger:** red, for deletes. **Shell:** for the navy frame.
- **Hover / press:** colour shift on hover (150 ms); press scales to 0.98. Hover styles apply only where the pointer can hover (`@media (hover: hover)`): on a touch screen, a tapped control would keep them.
- **Busy:** keeps its label (for screen readers), adds `aria-busy`, ignores presses, and shows a slow shimmer sweep. It uses `aria-disabled`, not `disabled`, so keyboard focus stays on it.
- **Key:** a button that a key presses too shows it (`shortcut`, drawn by `Kbd`), such as S on **Start practice**. Only where there is a pointer that hovers and a window of at least 40 rem, so a touch screen shows none and a narrow window keeps the room for the label. It is a picture for the eye; the shortcuts sheet lists every key for screen readers.
- Buttons default to `type="button"`, so they never submit a form by accident.

### Icon buttons

Always have a text label (`aria-label` and tooltip title). Variants: ghost, shell, soft, danger, and listening (the microphone while it hears someone). Listening is the only place where red fills a control. A ring around it grows with the voice, by at most 4 px; with reduced motion there is none.

### Chips

- **Style:** pill, 36 px, outlined with a hairline and no fill; an invisible extension gives a 44 px hit area. A name longer than its row ends in an ellipsis.
- **Toggle chips** (filters) set `aria-pressed` and turn navy when pressed. **Action chips** (suggestions) have no pressed state.
- Group chips in `ChipRow`, which gives the group a name for screen readers. On phones a row can scroll sideways. It then reaches the edges of its container: it takes the container's side padding as its own (16 px; a container with other padding sets `--chip-row-bleed`), and chips fade as they pass under it, so a cut chip shows that the row goes on.
- A filter has a chip for each value and none for "all": pressing the chosen chip again lets the filter go. The one exception is a row that is the screen's own switch, such as Today's topics, which starts with **All topics**.
- Several groups of filter chips stand in a panel beside the list from 64 rem. In narrower windows they wait behind a **Filters** button beside the search (a disclosure, with a `Badge` for how many are chosen), so the content starts right under the search.

### Panels and columns

- **Surface:** white, 16 px corners, card shadow, with 16 px of padding on phones, 20 px on tablets and 24 px on laptops.
- **Panel:** a surface with a title, for one group of a screen. The title is a noun ("Next review"). Beside it a `mark` (a count or a Hint), and at the end of its line one small `action` ("Open Inbox"). `hideTitle` leaves the title to screen readers when the content already shows what it is.
- **Columns:** the main column with an aside beside it from 64 rem. The aside stays in view while the main column scrolls, and scrolls by itself when it is taller than the room under the page's title. Then its main action, such as **Approve**, the foot of its panel, stays at the bottom edge. In narrower windows its parts follow the main column.
- **Fields:** a group of choices with a hairline between them. Each has its label at the start, with a Hint when it needs one, and its control at the end of the line, or under the label in a narrow group.

### Rows

A list of things to open (`Rows`, `Row`), one full-width link each, at least 72 px tall: a tile, the title, one line of detail, up to two short values and a chevron.

- **Tile:** the kind of thing as an icon on a 40 px square, so a list can be scanned without reading. Quiet (grey stone) is the rule. The soft navy wash marks a row that waits for the learner. It pulses slowly while the AI works on it. While the kind is not known, the icon says what goes on (a sparkle, a clock, an alert). Decorative: the row says the kind in words too, for screen readers, and what goes on in its detail.
- **The detail** is what the learner looks for next: a word's translations, a question's answer, never the kind again.
- **Values** (`RowValue`), such as the level and "Due in 5 days", line up in columns at the end of the rows from 38 rem. In a narrower list the last one stands at the end of the detail's line, and a `secondary` one goes to screen readers only.
- What a row says or does besides opening, such as **Try again**, goes under it, outside its link.
- Hairlines between rows start at the text, so the tiles read as one column.

### Data

- **Stats:** a few large numbers, each over its label ("7 Due"), side by side. For what a screen is about, not for decoration. While a number loads, a placeholder of its height stands over the label.
- **Tag:** a short state or property, such as "Ready". 24 px, 8 px corners and no outline, so it never looks like a chip that can be pressed. One tone for a state the learner can act on (soft navy), one for everything else (grey stone).
- **Badge:** a navy pill count. The number is hidden from screen readers and replaced by a full label ("3 new").

### Hint

Help behind a small info button, beside the label or the title it explains. One or two short sentences in a navy bubble, at most 17 rem wide. It opens on a press, not on hover, so it works the same by touch, mouse and keyboard; Escape, a press outside or moving on closes it. The button is named "About" and the label ("About Accent"), and the text is its description, so a screen reader reads it without opening anything. Use it for what a learner may want to know once. What they must know to go on, such as why a button waits, stays on the screen.

A control takes it as an element (`hint={<Hint about="Accent" text="…" />}`), so a control without one does not load the code that places the bubble. The capture sheet has none for that reason: it opens from every screen, so signed-out learners load it too (architecture.md §9, the sign-in gate's budget).

### Inputs / Fields

- **Style:** white, 12 px corners, 48 px tall, 1 px hairline inset.
- **Focus:** the inset grows to 2 px navy. With forced colours (Windows contrast themes), which drop shadows, a transparent outline shows in the system's colour instead.
- **Error:** the inset turns red, the field is marked invalid, and the message replaces the hint below it. The message is announced when it shows, except for checks run as the learner types (the card editor, `announceError={false}`), which would talk over the typing: there the field has the message as its description, so a screen reader reads it with the field.
- **Trailing slot:** for the microphone button that text fields offer.

### List editor

A list the learner edits, such as a card's examples. Each entry has its name ("Example 2") in small grey type, with compact **Move up**, **Move down** and **Remove** icon buttons on the same line, and its fields below; a hairline separates entries. **Add** is a small ghost button after the last entry. Remove hides at the fewest entries a list allows, and Add at the most. Each entry is a group named after it, so its fields read as "Example 2". An entry keeps its fields while it moves, and focus follows it: after a move, focus stays on the entry; after Remove, it goes to the entry that took its place (to its first field once the list is at its fewest and Remove is gone), else to Add; after Add, into the new entry's first field.

### Segmented control

Two to four short options of equal width, each 44 px tall, with a sliding indicator (raised) on a grey stone track. Use it for small, visible choices (US or UK accent, theme). A label wraps inside its segment; with larger text or wider spacing, a word too long for its segment breaks instead of running into the next one. The indicator slides only to an option the learner picks. It is placed at once when the page opens, when the control resizes, or when the value changes from elsewhere. With reduced motion it moves at once.

### Select

One choice from a long list, such as the device's voices or a language to add. It is the browser's own select ([ADR 0014](docs/decisions/0014-native-select.md)), drawn like a text field (white, 12 px corners, 48 px, hairline inset, navy on focus) with a chevron. Its list is the device's own picker: on phones that is a full-height sheet, easier than a popover for long lists. A placeholder line ("Choose a language") reads as a hint and cannot be chosen. The shown choice stays when the list is rebuilt, such as when the device's voices arrive.

### Stepper

A number within a small range, changed one step at a time (memory targets, speech speed): the label at the start, and − value + on the grey stone track of the segmented control at the end. The value is a spin button (Kobalte's number field): Up and Down arrows step, Page Up and Page Down take ten steps, Home and End jump to the ends, and screen readers hear the formatted value ("85%"). A typed value also works; it counts once it is whole and within the range, and leaving the field keeps it within the range; an empty field or a value off the grid gives way to the stored value. Page Up and Page Down count from the value, not from the minimum. The mouse wheel does not change it, so scrolling the page never changes a setting. Numbers read as the English copy writes them, whatever the device's language. The − and + buttons are for the pointer, so they stay out of the Tab order and return focus to the value.

### Switch

An on/off setting. The whole row, including the label, is the hit area.

### Sheet

The one modal. On phones it slides up from the bottom (400 ms in, 350 ms out). From tablets up it is a centred dialog that fades and scales in (250 ms) and out (150 ms). Focus moves inside, Tab stays inside, and Escape or a tap outside closes it. On close, focus returns at once to the control that opened it, and the closing sheet ignores input while its exit animation plays. It leaves the page when that animation ends, or at the latest after the longest motion token (`--duration-very-slow`), so an animation that runs too long, or one a hidden tab paused, never keeps a closed sheet on the page. A sheet that closes before focus has moved inside takes no focus. A sticky footer holds the main action or the chat composer. A sheet with only text (`textOnly`) lets Tab reach its body, a region named by the title, so the keyboard can scroll it.

### Menu

A dropdown of actions from an icon button. Destructive items are red; put them last. It opens with a short scale and fade and closes at once.

### Toast

One short sentence at the bottom (above the tab bar on phones), with at most one action, usually Undo. Toasts announce politely (`aria-live="polite"`) and never take focus. Their region is named "Notifications". 4 s, or 6 s with an action. At most two at once: a third takes the place of the oldest, so toasts never queue. They rise in and leave at once.

Nothing pauses a toast, and its time does not start again: a learner who goes to another window and comes back later does not find the old ones. When the time is up it leaves, unless the keyboard's focus is on it. A click or a tap does not focus it. While the pointer moves over a toast, every toast has at least 2 s left. News from the background waits for the learner: a save that failed later, and any toast that comes while the page is hidden, gets its time when they are back.

A toast never covers a screen's bottom bar, and keeps 12 px from it: when the screen has one that comes within 12 px of the toasts' usual place, toasts sit 12 px above it, on phones and laptops. A bar that ends higher, such as Practice's actions under a short card on a laptop, leaves the toasts there: lifted above it, they would cover the card. They move up at once when a bar comes or grows, so they never pass over it, and glide down (250 ms, `--ease-smooth-out`) when a bar goes or gets shorter. When toasts that stood above such a higher bar no longer reach it, as when one of two goes, they move back below it at once, for the same reason. When scrolling or the page's layout moves the bar, as when it rises off its edge at the end of the page, they follow it at once. With reduced motion they always move at once. The lift is a `translate` above the usual place, so the move needs no layout.

### Bottom bar

The bar of actions at the bottom of a screen, such as Approve or the grade buttons: `BottomBar`. The screen places and styles it, usually sticky above the tab bar or the window's edge. There it is as wide as the page, so a card passes under it whole, with its shadow, and its buttons line up with the card's edges. When it ends the page, it takes the free space under the content (`--page-end`) as well, so its buttons do not move at the end of a scroll. Where there is room, the actions go to the card instead: from tablets up Practice puts them right under it, at most 32 rem wide, and from 64 rem Approve stands in the panel beside it. While a sticky bar sits at its sticky edge, with content scrolling under it, it has `data-stuck`: Practice and the Library's **Save** show the bar's hairline only then, as right under the card nothing scrolls under it. It tells the toasts how high it reaches, so they show above it when it reaches their place (Toast). With two bars at once, as while one screen replaces another, the higher one counts.

The next actions often stand where the last ones did: Approve on the next card, the grades after **Show answer**. So actions that come into a bar take no click for 400 ms (`--duration-double-click`, the same with reduced motion), and the second click of a double click does nothing to a card nobody has seen. Keys work at once.

### Banner and empty state

- **Banner:** a calm notice (update ready, no connection, cannot save): an icon, one short sentence, and at the end of the line a short value, one action, or both. On phones it is a strip under the header, as wide as the screen. From tablets up it stands in the page with rounded corners, as wide as the content; in Practice, as wide as the card. It slides in and stays until resolved.
- **Empty state:** a tile with the icon of what the screen is about (an alert when something failed), a short title, one sentence and one action, centred in its column at the top of its room. Never apologetic, never guilt.

### Shimmer and skeleton

The state of work whose end the learner waits for, mostly the AI's. **ShimmerText** sweeps a soft highlight across a status line ("Writing the card"). It is a polite live region, except in a list of rows that each show it: there one status for the whole list speaks for them (`live={false}` on the rows), as a region per row would talk over the others. **Skeleton** bars hold the shape of content that is coming. With reduced motion, both are static.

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
- **Do** look at every screen at 320, 390, 820, 1180, 1440 and 1920 px before it is done.

### Don't:

- **Don't** add a second accent colour, gradients or decorative illustrations.
- **Don't** put shadows on resting content.
- **Don't** use red, counters or streaks to signal that the learner is behind.
- **Don't** leave a browser-default element unstyled.
- **Don't** animate layout properties (width, height, top) when a transform or opacity does the job; the accordion's height animation is the one exception.
