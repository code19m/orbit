// Shared setup for DOM tests (jsdom). jsdom lacks matchMedia; components read it for motion
// and theme preferences, so a quiet default is provided.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) satisfies MediaQueryList;
}

// jsdom has no Web Animations API. Components wait for exit animations with getAnimations;
// with no animations they finish at once, as in a browser with nothing animating.
if (!Element.prototype.getAnimations) {
  Element.prototype.getAnimations = () => [];
}

// jsdom has no ResizeObserver (BottomBar measures the screen's bar with it) and no pointer
// capture (Kobalte toasts use it for swipe). Nothing is laid out, so no-ops suffice.
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    // Same shape as the real constructor; nothing is laid out, so the callback never runs.
    constructor(readonly callback: ResizeObserverCallback) {}
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
}
