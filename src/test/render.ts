import type { JSX } from '@solidjs/web';
import { render } from '@solidjs/web';
import { onTestFinished } from 'vitest';

/**
 * Renders a component into a fresh container for a DOM test.
 * `@solidjs/testing-library` targets Solid 1, so tests use `@solidjs/web` directly
 * with `@testing-library/dom` queries. The tree is disposed when the test ends, or earlier
 * with `unmount`, for a test that renders the screen again as a reload would.
 */
export function renderTest(component: () => JSX.Element) {
  const container = document.createElement('div');
  document.body.append(container);
  const dispose = render(component, container);
  let mounted = true;
  const unmount = () => {
    if (!mounted) return;
    mounted = false;
    dispose();
    container.remove();
  };
  onTestFinished(unmount);
  return { container, unmount };
}
