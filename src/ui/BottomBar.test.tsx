import { screen } from '@testing-library/dom';
import { createSignal, flush, Show } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderTest } from '~/test/render';
import { failOnStrictReads } from '~/test/strict-reads';
import { BottomBar } from './BottomBar';
import { ToastRegion } from './Toast';

/*
 * jsdom lays nothing out, so each bar gets a box by its class, and every other element (the
 * viewport's bottom edge among them) sits at the bottom of the viewport. The toast region is
 * where the result shows: it carries the inset that its CSS lifts it by, and data-glide when it
 * should glide there rather than move at once.
 */
let viewport = 800;
const boxes = new Map<string, { top: number; height: number }>();
let observers: { callback: ResizeObserverCallback; targets: Set<Element> }[] = [];

beforeEach(() => {
  viewport = 800;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const box = [...this.classList].map((name) => boxes.get(name)).find(Boolean) ?? {
      top: viewport,
      height: 0,
    };
    return DOMRect.fromRect({ x: 0, y: box.top, width: 400, height: box.height });
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      targets = new Set<Element>();
      constructor(callback: ResizeObserverCallback) {
        observers.push({ callback, targets: this.targets });
      }
      observe(target: Element) {
        this.targets.add(target);
      }
      unobserve(target: Element) {
        this.targets.delete(target);
      }
      disconnect() {
        this.targets.clear();
      }
    },
  );
});

afterEach(() => {
  boxes.clear();
  observers = [];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What a browser does when an observed element changes size. */
function resize(target: Element) {
  for (const { callback, targets } of observers) {
    if (targets.has(target)) callback([{ target } as ResizeObserverEntry], {} as ResizeObserver);
  }
  flush();
}

/** What a browser does when the page scrolls or the window resizes. */
function fire(type: 'scroll' | 'resize') {
  window.dispatchEvent(new Event(type));
  flush();
}

const region = () => screen.getByRole('region');
const inset = () => region().style.getPropertyValue('--bottom-bar-inset');
const glides = () => region().hasAttribute('data-glide');
const bar = () => document.querySelector('.bar') as Element;

describe('BottomBar', () => {
  failOnStrictReads();

  it('keeps toasts above the bar while it is on screen, and leaves nothing behind', () => {
    boxes.set('bar', { top: 700, height: 76 });
    const [shown, setShown] = createSignal(false);
    renderTest(() => (
      <>
        <ToastRegion />
        <Show when={shown()}>
          <BottomBar class="bar">Approve</BottomBar>
        </Show>
      </>
    ));
    flush();
    const page = document.body.childElementCount;
    expect(inset()).toBe('');

    setShown(true);
    flush();
    // Its top edge is 100 px above the bottom of the viewport.
    expect(inset()).toBe('100px');

    setShown(false);
    flush();
    expect(inset()).toBe('');
    expect(document.body.childElementCount).toBe(page);
  });

  it('moves toasts up at once, so they never pass over the bar, and lets them glide down', () => {
    boxes.set('bar', { top: 700, height: 76 });
    const [shown, setShown] = createSignal(false);
    renderTest(() => (
      <>
        <ToastRegion />
        <Show when={shown()}>
          <BottomBar class="bar">Approve</BottomBar>
        </Show>
      </>
    ));
    flush();

    // The screen with the bar opens.
    setShown(true);
    flush();
    expect(inset()).toBe('100px');
    expect(glides()).toBe(false);

    // A hint line makes the bar taller.
    boxes.set('bar', { top: 674, height: 102 });
    resize(bar());
    expect(inset()).toBe('126px');
    expect(glides()).toBe(false);

    // The hint goes.
    boxes.set('bar', { top: 700, height: 76 });
    resize(bar());
    expect(inset()).toBe('100px');
    expect(glides()).toBe(true);

    // The screen with the bar closes.
    setShown(false);
    flush();
    expect(inset()).toBe('');
    expect(glides()).toBe(true);
  });

  it('moves toasts at once with the bar when scrolling, the page or the window moves it', () => {
    boxes.set('bar', { top: 700, height: 76 });
    renderTest(() => (
      <>
        <ToastRegion />
        <BottomBar class="bar">Approve</BottomBar>
      </>
    ));
    flush();

    // Scrolled to the end of the page, the bar rises off its sticky edge.
    boxes.set('bar', { top: 668, height: 76 });
    fire('scroll');
    expect(inset()).toBe('132px');

    // The page grows (an answer shows), and the bar drops back to its sticky edge.
    boxes.set('bar', { top: 700, height: 76 });
    resize(document.documentElement);
    expect(inset()).toBe('100px');
    expect(glides()).toBe(false);

    // The page gets shorter at its end without a scroll, and the bar rises again.
    boxes.set('bar', { top: 668, height: 76 });
    resize(document.documentElement);
    expect(inset()).toBe('132px');

    // A phone shows its toolbar again: the viewport's bottom edge moves up past the bar,
    // which stays where it was.
    viewport = 760;
    fire('resize');
    expect(inset()).toBe('92px');
    expect(glides()).toBe(false);
  });

  it('keeps toasts above the higher of two bars, as while one screen replaces another', () => {
    boxes.set('leaving', { top: 700, height: 76 });
    boxes.set('coming', { top: 600, height: 176 });
    const [leaving, setLeaving] = createSignal(true);
    const [coming, setComing] = createSignal(false);
    renderTest(() => (
      <>
        <ToastRegion />
        <Show when={leaving()}>
          <BottomBar class="leaving">Approve</BottomBar>
        </Show>
        <Show when={coming()}>
          <BottomBar class="coming">Remembered</BottomBar>
        </Show>
      </>
    ));
    flush();

    setComing(true);
    flush();
    expect(inset()).toBe('200px');

    // The lower bar that goes first does not take the higher one's place with it.
    setLeaving(false);
    flush();
    expect(inset()).toBe('200px');

    // The higher bar counts, also when the lower one came last.
    setLeaving(true);
    flush();
    expect(inset()).toBe('200px');

    setComing(false);
    flush();
    expect(inset()).toBe('100px');
  });

  // The app mounts its toasts after the screens, so a bar can come first.
  it.each([
    ['the toasts', 'toasts'],
    ['the bar', 'bar'],
  ] as const)(
    'leaves toasts in their place below a bar that ends above them, until one reaches it (%s mounted first)',
    (_, first) => {
      // A bar under a short card on a laptop: it ends 300 px above the bottom of the viewport.
      boxes.set('bar', { top: 424, height: 76 });
      const [both, setBoth] = createSignal(false);
      renderTest(() => (
        <>
          <Show when={first === 'toasts' || both()}>
            <ToastRegion />
          </Show>
          <Show when={first === 'bar' || both()}>
            <BottomBar class="bar">Show answer</BottomBar>
          </Show>
        </>
      ));
      flush();
      setBoth(true);
      flush();
      // The toasts' usual place: 24 px above the bottom, as tall as the toasts shown.
      let toasts = 0;
      region().style.bottom = '24px';
      Object.defineProperty(region(), 'offsetHeight', { get: () => toasts });
      fire('resize');
      expect(inset()).toBe('');

      // A longer card brings the bar down to 50 px above the bottom: still clear of the place.
      boxes.set('bar', { top: 674, height: 76 });
      fire('scroll');
      expect(inset()).toBe('');

      // A toast comes and reaches 76 px up, over the bar: the toasts move above it at once.
      toasts = 52;
      resize(region());
      expect(inset()).toBe('126px');
      expect(glides()).toBe(false);

      // It goes, and they glide back down.
      toasts = 0;
      resize(region());
      expect(inset()).toBe('');
      expect(glides()).toBe(true);
    },
  );

  it('lets toasts stay low while the bar is not displayed', () => {
    // A bar with `display: none` has an empty box at the top of the page.
    boxes.set('bar', { top: 0, height: 0 });
    renderTest(() => (
      <>
        <ToastRegion />
        <BottomBar class="bar">Approve</BottomBar>
      </>
    ));
    flush();

    expect(inset()).toBe('');
  });
});
