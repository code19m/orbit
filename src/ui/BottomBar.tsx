import type { JSX } from '@solidjs/web';
import { createSignal, onSettled } from 'solid-js';
import styles from './BottomBar.module.css';

/*
 * Toasts stand above the bottom bars on screen (ToastRegion), so they never cover a bar's
 * controls. This module knows the bars that are mounted and how high the highest one reaches.
 * A bar that ends above the toasts' usual place, with the space toasts keep from a bar, such as
 * the actions under a short practice card on a laptop, does not count: the toasts cover nothing
 * there, and lifted above it they would cover the card.
 *
 * A sticky bar is not always in the same place. It rises off its sticky edge when the page is
 * short or scrolled to its end, and it grows when it shows a hint. So it is measured again
 * whenever one of those can happen: the bar, the page or the toasts change size, a scroller
 * scrolls, or the window resizes. Each time, a bar at its sticky edge gets `data-stuck`.
 */

/** Where the highest bottom bar on screen reaches, and how the toasts get there. */
export interface BottomBarPlace {
  /**
   * How far its top edge is above the bottom edge of the viewport, in pixels; undefined when
   * no bar is on screen.
   */
  inset: number | undefined;
  /**
   * True when a bar went or got shorter: the toasts glide down to their new place. Otherwise
   * they move at once: up, when a bar comes or grows, so they never pass over it; and with the
   * bar, when scrolling or layout moves it, as if attached.
   */
  glide: boolean;
}

const bars = new Set<HTMLElement>();
const [place, setPlace] = createSignal<BottomBarPlace>(
  { inset: undefined, glide: false },
  { equals: (a, b) => a.inset === b.inset && a.glide === b.glide },
);
/** The inset last measured; none (no bar) is lower than any. */
let last = Number.NEGATIVE_INFINITY;
let observer: ResizeObserver | undefined;
/**
 * An empty box fixed to the bottom of the viewport, as the toasts are. Its top is the edge their
 * offset counts from, also while a phone's toolbar slides in or out and the viewport grows.
 */
let edge: HTMLElement | undefined;
/** The toasts' region (ToastRegion), whose usual place decides which bars count. */
let toasts: HTMLElement | undefined;

/**
 * Where the highest bottom bar on screen reaches. With two bars at once, as while one screen
 * replaces another, the higher one counts, so a toast clears both.
 */
export const bottomBarPlace = place;

/**
 * How far above the viewport's bottom edge the toasts reach at their usual place: their offset
 * from it, their height and the space they keep from a bar above them (their top margin, which
 * moves nothing), none of which counts their lift (a `translate`). Unknown, before the region is
 * there or when its offset cannot be read, it is endless: every bar counts, so toasts never
 * cover one.
 */
function toastsReach(): number {
  if (!toasts) return Number.POSITIVE_INFINITY;
  const style = getComputedStyle(toasts);
  const offset = Number.parseFloat(style.bottom);
  if (!Number.isFinite(offset)) return Number.POSITIVE_INFINITY;
  return offset + toasts.offsetHeight + (Number.parseFloat(style.marginTop) || 0);
}

/**
 * Whether a sticky bar sits at its sticky edge, as under content taller than the screen, rather
 * than at its place in the page. The page scrolls in the viewport, whose bottom edge is
 * `bottom`. Within a pixel, as layout rounds the bar's place.
 */
function stuck(bar: HTMLElement, box: DOMRect, bottom: number): boolean {
  const style = getComputedStyle(bar);
  const offset = Number.parseFloat(style.bottom);
  return style.position === 'sticky' && Number.isFinite(offset) && box.bottom > bottom - offset - 1;
}

/** `barChanged`: a bar came, went or changed height, rather than being moved. */
function measure(barChanged: boolean) {
  if (!edge) return;
  const bottom = edge.getBoundingClientRect().top;
  const reach = toastsReach();
  let inset = Number.NEGATIVE_INFINITY;
  // The toasts stood over a bar that no longer counts, and go below it.
  let below = false;
  for (const bar of bars) {
    const box = bar.getBoundingClientRect();
    // A bar that is not displayed has an empty box at the top of the page; it covers nothing.
    const displayed = box.height > 0;
    bar.toggleAttribute('data-stuck', displayed && stuck(bar, box, bottom));
    if (!displayed) continue;
    // A bar that ends above the toasts leaves them where they are.
    if (bottom - box.bottom >= reach) {
      if (last > bottom - box.bottom) below = true;
      continue;
    }
    inset = Math.max(inset, bottom - box.top);
  }
  // Toasts that go below a bar they stood over move at once: a glide would pass over it.
  const glide = barChanged && inset < last && !below;
  last = inset;
  setPlace({ inset: inset === Number.NEGATIVE_INFINITY ? undefined : inset, glide });
}

const follow = () => measure(false);

// Capture: a scroll inside any scroller can move a bar that sticks to it.
const CAPTURE = { capture: true } as const;

function watch(bar: HTMLElement): () => void {
  if (bars.size === 0) {
    edge = document.createElement('div');
    edge.className = styles.edge ?? '';
    edge.setAttribute('aria-hidden', 'true');
    document.body.append(edge);
    observer = new ResizeObserver((entries) => {
      // A bar or the toasts changed height, or a page that changed size only moved the bars.
      measure(entries.some((entry) => entry.target !== document.documentElement));
    });
    // A page that becomes shorter than the screen lets a sticky bar rise off its edge.
    observer.observe(document.documentElement);
    // A toast that comes can reach down to a bar that sits above the others.
    if (toasts) observer.observe(toasts);
    window.addEventListener('scroll', follow, CAPTURE);
    window.addEventListener('resize', follow);
  }
  bars.add(bar);
  observer?.observe(bar);
  measure(true);
  return () => {
    bars.delete(bar);
    observer?.unobserve(bar);
    measure(true);
    if (bars.size === 0) {
      observer?.disconnect();
      observer = undefined;
      window.removeEventListener('scroll', follow, CAPTURE);
      window.removeEventListener('resize', follow);
      edge?.remove();
      edge = undefined;
    }
  };
}

/**
 * Follows the toasts' region (ToastRegion calls it once it is mounted), so that a bar above
 * the toasts' usual place leaves them there. Returns the function that stops following it.
 */
export function watchToasts(region: HTMLElement): () => void {
  toasts = region;
  observer?.observe(region);
  measure(true);
  return () => {
    observer?.unobserve(region);
    if (toasts === region) toasts = undefined;
    measure(true);
  };
}

export interface BottomBarProps {
  class?: string | undefined;
  children: JSX.Element;
}

/**
 * The bar of actions at the bottom of a screen, such as Approve or the grade buttons. The screen
 * places and styles it (usually sticky); toasts then show above it instead of over it. While a
 * sticky bar sits at its sticky edge, with content scrolling under it, it has `data-stuck`.
 * Actions that come into the bar take no click for the time of a double click (BottomBar.module.css).
 */
export function BottomBar(props: BottomBarProps) {
  // Set by the ref before the component settles.
  let bar!: HTMLDivElement;
  onSettled(() => watch(bar));
  return (
    <div ref={bar} class={[styles.bar, props.class]}>
      {props.children}
    </div>
  );
}
