# 0010. CSS design tokens and unstyled Kobalte primitives

- Status: Accepted
- Date: 2026-12-04

## Context

The interface must be minimal but production-grade. Every element must be designed and finished, with no browser defaults and no generic component-kit look. Dialogs, menus, toasts, switches and tabs must be accessible by keyboard and screen reader. Motion follows the transitions.dev motion tokens, which are plain CSS.

## Decision

- **Tokens:** design tokens as CSS custom properties in `src/styles/tokens.css` (colour, type, space, radius, elevation, motion). `DESIGN.md` is the human-readable source. Each token appears exactly once.
- **Component styling:** CSS Modules per component in `src/ui/`. No utility framework.
- **Behaviour and accessibility:** Kobalte 2 headless primitives, styled entirely by us.
- **Motion:** transitions.dev recipes adapted to our tokens, with a `prefers-reduced-motion` path for every animation.
- **Fonts:** self-hosted variable fonts (no runtime requests to Google Fonts), subset to Latin and Cyrillic.

## Alternatives considered

- **Tailwind:** fast to start, but it spreads design decisions across markup and tends to look like every Tailwind app. Tokens plus modules keep each decision in one place.
- **A styled kit (for example SUID or Park UI):** a recognisable stock look, which contradicts the brief.
- **Our own headless primitives:** reinventing focus traps and ARIA patterns is where accessibility bugs come from.

## Consequences

- Components look like Orbit, not like a library.
- Theming (light and dark) is a token swap.
- More CSS to write and review. `DESIGN.md` and the token file must stay in sync. The design phase owns both.

## Notes

- 2026-12-05: the body font also ships its Greek subset, because IPA uses θ (as in "think"). It loads only when a page shows a Greek letter (`unicode-range` in `src/styles/fonts.css`). This keeps the decision: still self-hosted and subset.
