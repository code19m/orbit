/** Waits before a script that did not load is asked for again; the last one repeats. */
const AGAIN_MS = [5_000, 30_000, 120_000];

/**
 * Asks for a script of the page again each time it does not load. The browser asks only once, so
 * without a connection it would never come, and whatever waits for it would wait for ever. The
 * next try is when the browser finds a network, or after a pause: it does not always tell.
 */
export function insistOnScript(script: HTMLScriptElement, failures = 0): void {
  const askAgain = () => {
    clearTimeout(timer);
    window.removeEventListener('online', askAgain);
    // An element asks for its script once, so a new one takes its place.
    const next = document.createElement('script');
    next.src = script.src;
    next.onload = script.onload;
    insistOnScript(next, failures + 1);
    script.replaceWith(next);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = () => {
    timer = setTimeout(askAgain, AGAIN_MS[Math.min(failures, AGAIN_MS.length - 1)]);
    window.addEventListener('online', askAgain);
  };
  script.addEventListener('error', wait, { once: true });
}
