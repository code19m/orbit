import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { Stepper } from './Stepper';

function setup(start: number, disabled = false) {
  const [value, setValue] = createSignal(start);
  renderTest(() => (
    <Stepper
      label="Target"
      description="Higher means more reviews."
      value={value()}
      min={0.7}
      max={0.97}
      step={0.01}
      format={(v) => `${Math.round(v * 100)}%`}
      onChange={setValue}
      disabled={disabled}
    />
  ));
  return { value, spin: () => screen.getByRole('spinbutton', { name: 'Target' }) };
}

describe('Stepper', () => {
  it('steps with the arrow keys, jumps with Home and End, and reads the formatted value', async () => {
    const user = userEvent.setup();
    const { value, spin } = setup(0.85);
    expect(spin().getAttribute('aria-valuetext')).toBe('85%');
    expect(spin().getAttribute('aria-describedby')).toBeTruthy();

    await user.tab();
    expect(document.activeElement).toBe(spin());
    await user.keyboard('{ArrowUp}{ArrowUp}');
    // On the grid: 0.87, not 0.8699999999999999.
    expect(value()).toBe(0.87);
    expect(spin().textContent).toBe('87%');
    await user.keyboard('{ArrowDown}');
    expect(value()).toBe(0.86);
    await user.keyboard('{End}');
    expect(value()).toBe(0.97);
    await user.keyboard('{Home}');
    expect(value()).toBe(0.7);
  });

  it('stops at the ends, and the buttons keep focus on the value', async () => {
    const user = userEvent.setup();
    const { value, spin } = setup(0.96);
    const increase = screen.getByRole('button', { name: 'Increase Target' });

    await user.click(increase);
    expect(value()).toBe(0.97);
    expect(document.activeElement).toBe(spin());
    expect((increase as HTMLButtonElement).disabled).toBe(true);
    await user.keyboard('{ArrowUp}');
    expect(value()).toBe(0.97);

    await user.click(screen.getByRole('button', { name: 'Decrease Target' }));
    expect(value()).toBe(0.96);
  });

  it('changes nothing while disabled and leaves the Tab order', async () => {
    const user = userEvent.setup();
    const { value, spin } = setup(0.85, true);

    expect(spin().getAttribute('aria-disabled')).toBe('true');
    await user.tab();
    expect(document.activeElement).not.toBe(spin());
    spin().focus();
    await user.keyboard('{ArrowUp}');
    expect(value()).toBe(0.85);
  });
});
