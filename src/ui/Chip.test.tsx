import { screen } from '@testing-library/dom';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { Chip } from './Chip';

describe('Chip', () => {
  it.each([
    { pressed: true, expected: 'true' },
    { pressed: false, expected: 'false' },
    { pressed: undefined, expected: null },
  ])('announces pressed=$pressed as aria-pressed $expected', ({ pressed, expected }) => {
    renderTest(() => <Chip pressed={pressed}>Idioms</Chip>);
    expect(screen.getByRole('button', { name: 'Idioms' }).getAttribute('aria-pressed')).toBe(
      expected,
    );
  });
});
