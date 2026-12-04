import type { JSX } from '@solidjs/web';
import { render } from '@solidjs/web';
import { onTestFinished } from 'vitest';

/**
 * Renders a component into a fresh container for a DOM test.
 * `@solidjs/testing-library` targets Solid 1, so tests use `@solidjs/web` directly
 * with `@testing-library/dom` queries. The tree is disposed when the test ends.
 */
export function renderTest(component: () => JSX.Element) {
  const container = document.createElement('div');
  document.body.append(container);
  const dispose = render(component, container);
  onTestFinished(() => {
    dispose();
    container.remove();
  });
  return { container };
}
