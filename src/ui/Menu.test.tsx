import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { Menu, type MenuItem } from './Menu';

/** New objects on every call, as a screen builds its menu from a listener's snapshot. */
const actions = (discardDisabled: boolean): MenuItem[] => [
  { label: 'Draft again', onSelect: () => {} },
  { label: 'Discard', danger: true, disabled: discardDisabled, onSelect: () => {} },
];

describe('Menu', () => {
  it('keeps the keyboard position when its items are rebuilt, and shows their changes', async () => {
    const [items, setItems] = createSignal(actions(false));
    renderTest(() => <Menu label="More actions" items={items()} />);
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await screen.findByRole('menu');
    await userEvent.keyboard('{ArrowDown}');
    const focused = document.activeElement;
    expect(focused?.getAttribute('role')).toBe('menuitem');

    setItems(actions(true));
    flush();

    expect(document.activeElement).toBe(focused);
    expect(screen.getByRole('menuitem', { name: 'Discard' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
  });
});
