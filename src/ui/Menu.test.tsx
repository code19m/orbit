import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { renderTest } from '~/test/render';
import { failOnEffectFeedback, failOnStrictReads } from '~/test/strict-reads';
import { Menu, type MenuItem } from './Menu';

/** New objects on every call, as a screen builds its menu from a listener's snapshot. */
const actions = (discardDisabled: boolean): MenuItem[] => [
  { label: 'Draft again', onSelect: () => {} },
  { label: 'Discard', danger: true, disabled: discardDisabled, onSelect: () => {} },
];

describe('Menu', () => {
  failOnStrictReads();
  // Picking an item closes the menu, and Kobalte then clears its focused item in an effect:
  // the one finding the guard accepts (src/test/strict-reads.ts). Nothing else may.
  failOnEffectFeedback();

  it('runs the picked item and closes', async () => {
    const picked = vi.fn();
    renderTest(() => (
      <Menu
        label="More actions"
        items={[
          { label: 'Draft again', onSelect: picked },
          { label: 'Discard', danger: true, onSelect: () => {} },
        ]}
      />
    ));
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Draft again' }));

    expect(picked).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('keeps the keyboard position when its items are rebuilt, and shows their changes', async () => {
    const [items, setItems] = createSignal(actions(false));
    renderTest(() => <Menu label="More actions" items={items()} />);
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    // Focus an item directly: a key pressed before Kobalte registers the items is lost.
    const focused = await screen.findByRole('menuitem', { name: 'Draft again' });
    focused.focus();
    expect(document.activeElement).toBe(focused);

    setItems(actions(true));
    flush();

    expect(document.activeElement).toBe(focused);
    expect(screen.getByRole('menuitem', { name: 'Discard' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
  });
});
