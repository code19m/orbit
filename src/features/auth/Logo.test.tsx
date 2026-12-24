import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { Logo } from './Logo';
import styles from './Logo.module.css';

// Vitest runs from the project root.
const read = (path: string) => readFileSync(path, 'utf8');

const shapes = (drawing: ParentNode) => [...drawing.querySelectorAll('rect, path')];
const outline = (shape: Element) =>
  ['d', 'width', 'height', 'rx'].map((name) => shape.getAttribute(name));

/** The colour that each class of the logo gives a shape, by way of its token. */
function fills(): Map<string | null | undefined, string | undefined> {
  const tokens = read('src/styles/tokens.css');
  const rules = read('src/features/auth/Logo.module.css').matchAll(
    /\.(\w+) \{\s*fill: var\((--[\w-]+)\);/g,
  );
  return new Map(
    [...rules].map(([, name = '', token]) => [
      styles[name],
      tokens.match(new RegExp(`${token}: (#\\w+);`))?.[1],
    ]),
  );
}

describe('Logo', () => {
  it('draws the same shapes in the same colours as the app icon', () => {
    const icon = shapes(
      new DOMParser().parseFromString(read('public/favicon.svg'), 'image/svg+xml'),
    );
    const { container } = renderTest(() => <Logo tile />);
    const logo = shapes(container);

    expect(logo.map(outline)).toEqual(icon.map(outline));
    expect(logo.map((shape) => fills().get(shape.getAttribute('class')))).toEqual(
      icon.map((shape) => shape.getAttribute('fill')?.toLowerCase()),
    );
  });

  it('has a file for each icon that the page and the manifest name', () => {
    const icons = [
      ...read('index.html').matchAll(/<link rel="(?:apple-touch-)?icon" href="\/([^"]+)"/g),
      ...read('vite.config.ts').matchAll(/src: '\/([^']+\.png)'/g),
    ].map(([, file]) => `public/${file}`);

    expect(icons).toHaveLength(5);
    expect(icons.filter((file) => !existsSync(file))).toEqual([]);
  });
});
