import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { SegmentedControl } from './SegmentedControl';

describe('SegmentedControl', () => {
  it('reports the chosen option and shows it as checked', async () => {
    const [accent, setAccent] = createSignal<'us' | 'uk'>('us');
    renderTest(() => (
      <SegmentedControl
        label="Accent"
        options={[
          { value: 'us', label: 'US' },
          { value: 'uk', label: 'UK' },
        ]}
        value={accent()}
        onChange={setAccent}
      />
    ));

    await userEvent.click(screen.getByRole('radio', { name: 'UK' }));

    expect(accent()).toBe('uk');
    expect((screen.getByRole('radio', { name: 'UK' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('radiogroup', { name: 'Accent' })).toBeTruthy();
  });
});
