import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { renderTest } from '~/test/render';
import { Stepper } from './Stepper';

function setup(start: number, disabled = false) {
  const [value, setValue] = createSignal(start);
  const onChange = vi.fn(setValue);
  renderTest(() => (
    <Stepper
      label="Target"
      description="Higher means more reviews."
      value={value()}
      min={0.7}
      max={0.97}
      step={0.01}
      formatOptions={{ style: 'percent' }}
      onChange={onChange}
      disabled={disabled}
    />
  ));
  return {
    value,
    onChange,
    spin: () => screen.getByRole('spinbutton', { name: 'Target' }) as HTMLInputElement,
  };
}

describe('Stepper', () => {
  it('steps with the arrow keys, jumps with Home and End, and reads the formatted value', async () => {
    const user = userEvent.setup();
    const { value, onChange, spin } = setup(0.85);
    expect(spin().value).toBe('85%');
    expect(spin().getAttribute('aria-valuetext')).toBe('85%');
    expect(spin().getAttribute('aria-describedby')).toBeTruthy();
    // The start value is not a change.
    expect(onChange).not.toHaveBeenCalled();

    await user.tab();
    expect(document.activeElement).toBe(spin());
    await user.keyboard('{ArrowUp}{ArrowUp}');
    // On the grid: 0.87, not 0.8699999999999999.
    expect(value()).toBe(0.87);
    expect(spin().value).toBe('87%');
    expect(spin().getAttribute('aria-valuetext')).toBe('87%');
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
    const increase = screen.getByRole('button', { name: 'Increase Target' }) as HTMLButtonElement;

    await user.click(increase);
    expect(value()).toBe(0.97);
    expect(document.activeElement).toBe(spin());
    expect(increase.disabled).toBe(true);
    expect(increase.tabIndex).toBe(-1);
    await user.keyboard('{ArrowUp}');
    expect(value()).toBe(0.97);

    await user.click(screen.getByRole('button', { name: 'Decrease Target' }));
    expect(value()).toBe(0.96);
  });

  it('takes a typed value once it is whole, and keeps it within the range', async () => {
    const user = userEvent.setup();
    const { value, onChange, spin } = setup(0.85);

    await user.tripleClick(spin());
    await user.keyboard('90');
    // "9" on the way is 9%, out of range, so only 90% is a change.
    expect(onChange.mock.calls).toEqual([[0.9]]);

    await user.tripleClick(spin());
    await user.keyboard('5');
    expect(value()).toBe(0.9);
    await user.tab();
    expect(value()).toBe(0.7);
    expect(spin().value).toBe('70%');
  });

  it('shows a new value from outside, such as a failed save', () => {
    const [value, setValue] = createSignal(0.85);
    renderTest(() => (
      <Stepper
        label="Target"
        value={value()}
        min={0.7}
        max={0.97}
        step={0.01}
        formatOptions={{ style: 'percent' }}
        onChange={() => {}}
      />
    ));

    setValue(0.9);
    const spin = screen.getByRole('spinbutton', { name: 'Target' }) as HTMLInputElement;
    return vi.waitFor(() => expect(spin.value).toBe('90%'));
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
