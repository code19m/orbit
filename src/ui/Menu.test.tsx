import { screen, waitFor } from '@testing-library/dom';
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
    const menu = await screen.findByRole('menu');
    // Kobalte moves focus into the menu after it mounts; a key pressed earlier goes nowhere.
    await waitFor(() => expect(document.activeElement).toBe(menu));
    await userEvent.keyboard('{ArrowDown}');
    await waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('menuitem'));
    const focused = document.activeElement;

    setItems(actions(true));
    flush();

    expect(document.activeElement).toBe(focused);
    expect(screen.getByRole('menuitem', { name: 'Discard' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
  });
});
