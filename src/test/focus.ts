import { onTestFinished } from 'vitest';

/**
 * Browsers move focus to the page when the focused control turns disabled (the focus fixup
 * rule); jsdom keeps it there. This does what the browser does, for the rest of the test.
 */
export function blurWhenDisabled(): void {
  const observer = new MutationObserver(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.matches(':disabled')) active.blur();
  });
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ['disabled'],
    subtree: true,
  });
  onTestFinished(() => observer.disconnect());
}
