import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { Icon } from './Icon';

describe('Icon', () => {
  it('draws the same icon in several places at once', () => {
    const { container } = renderTest(() => (
      <>
        <Icon name="check" />
        <Icon name="check" />
      </>
    ));
    const icons = container.querySelectorAll('svg');
    expect(icons).toHaveLength(2);
    for (const icon of icons) expect(icon.childElementCount).toBeGreaterThan(0);
  });
});
