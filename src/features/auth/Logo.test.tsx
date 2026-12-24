import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { Logo } from './Logo';

// Vitest runs from the project root.
const read = (path: string) => readFileSync(path, 'utf8');

const shapes = (drawing: ParentNode) => [...drawing.querySelectorAll('rect, path')];
const outline = (shape: Element) =>
  ['d', 'width', 'height', 'rx'].map((name) => shape.getAttribute(name));

describe('Logo', () => {
  it('draws the same shapes in the same colours as the app icon', () => {
    const icon = shapes(
      new DOMParser().parseFromString(read('public/favicon.svg'), 'image/svg+xml'),
    );
    const { container } = renderTest(() => <Logo tile />);
    expect(shapes(container).map(outline)).toEqual(icon.map(outline));

    const tokens = read('src/styles/tokens.css');
    const colours = ['brand', 'brand-planet', 'brand-ring'].map(
      (name) => tokens.match(new RegExp(`--color-${name}: (#\\w+);`))?.[1],
    );
    expect(icon.map((shape) => shape.getAttribute('fill')?.toLowerCase())).toEqual(colours);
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
