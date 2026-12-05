import { screen } from '@testing-library/dom';
import { createSignal, flush, Show } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderTest } from '~/test/render';
import { BottomBar } from './BottomBar';
import { ToastRegion } from './Toast';

/*
 * jsdom lays nothing out, so each bar gets a box by its class, and every other element (the
 * viewport's bottom edge among them) sits at the bottom of an 800 px viewport. The toast region
 * is where the result shows: it carries the inset that its CSS adds to its offset.
 */
const VIEWPORT = 800;
const boxes = new Map<string, { top: number; height: number }>();
let observers: { callback: ResizeObserverCallback; targets: Set<Element> }[] = [];

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const box = [...this.classList].map((name) => boxes.get(name)).find(Boolean) ?? {
      top: VIEWPORT,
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

/** What a browser does when the bar with this class changes size. */
function resize(name: string) {
  for (const { callback, targets } of observers) {
    const target = [...targets].find((element) => element.classList.contains(name));
    if (target) callback([{ target } as ResizeObserverEntry], {} as ResizeObserver);
  }
}

const region = () => screen.getByRole('region');
const inset = () => region().style.getPropertyValue('--bottom-bar-inset');

describe('BottomBar', () => {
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

  it('glides when the bar changes height, and follows at once when the bar is moved', () => {
    boxes.set('bar', { top: 700, height: 76 });
    renderTest(() => (
      <>
        <ToastRegion />
        <BottomBar class="bar">Approve</BottomBar>
      </>
    ));
    flush();

    // A hint line makes the bar taller.
    boxes.set('bar', { top: 674, height: 102 });
    resize('bar');
    flush();
    expect(inset()).toBe('126px');
    expect(region().hasAttribute('data-follow')).toBe(false);

    // Scrolled to the end of the page, the bar rises off its sticky edge.
    boxes.set('bar', { top: 642, height: 102 });
    window.dispatchEvent(new Event('scroll'));
    flush();
    expect(inset()).toBe('158px');
    expect(region().hasAttribute('data-follow')).toBe(true);

    // The window gets shorter, as when a phone shows its toolbar again.
    boxes.set('bar', { top: 674, height: 102 });
    window.dispatchEvent(new Event('resize'));
    flush();
    expect(inset()).toBe('126px');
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
