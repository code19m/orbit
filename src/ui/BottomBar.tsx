import type { JSX } from '@solidjs/web';
import { createSignal, onSettled } from 'solid-js';
import styles from './BottomBar.module.css';

/*
 * Toasts stand above the bottom bars on screen (ToastRegion), so they never cover a bar's
 * controls. This module knows the bars that are mounted and how high the highest one reaches.
 *
 * A sticky bar is not always in the same place. It rises off its sticky edge when the page is
 * short or scrolled to its end, and it grows when it shows a hint. So it is measured again
 * whenever one of those can happen: the bar or the page changes size, a scroller scrolls, or
 * the window resizes.
 */

/** Where the highest bottom bar on screen reaches. */
export interface BottomBarPlace {
  /** How far its top edge is above the bottom edge of the viewport, in pixels. */
  inset: number;
  /**
   * True when the bar came, went or changed height: the toasts move to their new place with
   * motion. False when scrolling or layout moved the bar: they follow it at once, as if attached.
   */
  glide: boolean;
}

const bars = new Set<HTMLElement>();
const [place, setPlace] = createSignal<BottomBarPlace | undefined>(undefined, {
  equals: (a, b) => a?.inset === b?.inset && a?.glide === b?.glide,
});
let observer: ResizeObserver | undefined;
/**
 * An empty box fixed to the bottom of the viewport, as the toasts are. Its top is the edge their
 * offset counts from, also while a phone's toolbar slides in or out and the viewport grows.
 */
let edge: HTMLElement | undefined;

/**
 * The highest bottom bar on screen, or undefined when there is none. With two bars at once, as
 * while one screen replaces another, the higher one counts, so a toast clears both.
 */
export const bottomBarPlace = place;

function measure(glide: boolean) {
  if (!edge) return;
  const bottom = edge.getBoundingClientRect().top;
  let inset: number | undefined;
  for (const bar of bars) {
    const box = bar.getBoundingClientRect();
    // A bar that is not displayed has an empty box at the top of the page; it covers nothing.
    if (box.height === 0) continue;
    inset = Math.max(inset ?? Number.NEGATIVE_INFINITY, bottom - box.top);
  }
  setPlace(inset === undefined ? undefined : { inset, glide });
}

const follow = () => measure(false);

const LISTEN = { capture: true, passive: true } as const;

function watch(bar: HTMLElement): () => void {
  if (bars.size === 0) {
    edge = document.createElement('div');
    edge.className = styles.edge ?? '';
    edge.setAttribute('aria-hidden', 'true');
    document.body.append(edge);
    observer = new ResizeObserver((entries) => {
      // A bar that changed height glides; a page that changed size only moved the bars.
      measure(entries.some((entry) => entry.target !== document.documentElement));
    });
    // A page that becomes shorter than the screen lets a sticky bar rise off its edge.
    observer.observe(document.documentElement);
    // Capture: a scroll inside any scroller can move a bar that sticks to it.
    window.addEventListener('scroll', follow, LISTEN);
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
      window.removeEventListener('scroll', follow, LISTEN);
      window.removeEventListener('resize', follow);
      edge?.remove();
      edge = undefined;
    }
  };
}

export interface BottomBarProps {
  class?: string | undefined;
  children: JSX.Element;
}

/**
 * The bar of actions at the bottom of a screen, such as Approve or the grade buttons. The screen
 * places and styles it (usually sticky); toasts then show above it instead of over it.
 */
export function BottomBar(props: BottomBarProps) {
  let bar: HTMLDivElement | undefined;
  onSettled(() => (bar ? watch(bar) : undefined));
  return (
    <div ref={bar} class={props.class}>
      {props.children}
    </div>
  );
}
