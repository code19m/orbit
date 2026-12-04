import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { Switch } from './Switch';

describe('Switch', () => {
  it('toggles from its label', async () => {
    const [checked, setChecked] = createSignal(false);
    renderTest(() => <Switch label="Show Uzbek" checked={checked()} onChange={setChecked} />);

    await userEvent.click(screen.getByText('Show Uzbek'));

    expect(checked()).toBe(true);
    expect((screen.getByRole('switch', { name: 'Show Uzbek' }) as HTMLInputElement).checked).toBe(
      true,
    );
  });
});
