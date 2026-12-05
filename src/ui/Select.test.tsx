import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { Select } from './Select';

describe('Select', () => {
  it('shows the placeholder until a choice, then reports and shows the choice', async () => {
    const [value, setValue] = createSignal<'de' | 'tr' | ''>('');
    renderTest(() => (
      <Select
        label="Add a language"
        description="New drafts use it."
        placeholder="Choose a language"
        options={[
          { value: 'de', label: 'German' },
          { value: 'tr', label: 'Turkish' },
        ]}
        value={value()}
        onChange={setValue}
      />
    ));
    const select = screen.getByRole('combobox', { name: 'Add a language' }) as HTMLSelectElement;
    expect(select.selectedOptions[0]?.textContent).toBe('Choose a language');
    expect(select.getAttribute('aria-describedby')).toBe(screen.getByText('New drafts use it.').id);

    await userEvent.selectOptions(select, 'Turkish');
    expect(value()).toBe('tr');

    setValue('de');
    await Promise.resolve();
    expect(select.value).toBe('de');
  });
});
