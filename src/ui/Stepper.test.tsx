import { fireEvent, screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { renderTest } from '~/test/render';
import { Stepper } from './Stepper';

interface Range {
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
}

/** A memory target by default: 70% to 97% in steps of 1%. */
function setup(start: number, range: Range = {}) {
  const [value, setValue] = createSignal(start);
  const onChange = vi.fn(setValue);
  renderTest(() => (
    <Stepper
      label="Target"
      description="Higher means more reviews."
      value={value()}
      min={range.min ?? 0.7}
      max={range.max ?? 0.97}
      step={range.step ?? 0.01}
      formatOptions={{ style: 'percent' }}
      onChange={onChange}
      disabled={range.disabled}
    />
  ));
  return {
    value,
    setValue,
    onChange,
    spin: () => screen.getByRole('spinbutton', { name: 'Target' }) as HTMLInputElement,
  };
}

describe('Stepper', () => {
  // Solid's dev build warns when a reactive value is read where it cannot update, such as in
  // an effect callback. The Stepper causes none.
  let warn: MockInstance<typeof console.warn>;
  beforeEach(() => {
    warn = vi.spyOn(console, 'warn');
  });
  afterEach(() => {
    const strictReads = warn.mock.calls.filter(([message]) =>
      String(message).includes('STRICT_READ'),
    );
    vi.restoreAllMocks();
    expect(strictReads).toEqual([]);
  });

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

  it('takes ten steps from the value with Page Up and Page Down, up to the ends', async () => {
    const user = userEvent.setup();
    const { value, spin } = setup(0.83);
    spin().focus();

    await user.keyboard('{PageUp}');
    expect(value()).toBe(0.93);
    await user.keyboard('{PageUp}');
    expect(value()).toBe(0.97);
    await user.keyboard('{PageDown}');
    expect(value()).toBe(0.87);
    await user.keyboard('{PageDown}{PageDown}');
    expect(value()).toBe(0.7);
    expect(spin().value).toBe('70%');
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
    await vi.waitFor(() => expect(spin().value).toBe('70%'));
  });

  it('shows the value again when the field is left empty', async () => {
    const user = userEvent.setup();
    const { value, onChange, spin } = setup(0.85);

    await user.tripleClick(spin());
    await user.keyboard('{Backspace}');
    await user.tab();

    await vi.waitFor(() => expect(spin().value).toBe('85%'));
    expect(spin().getAttribute('aria-valuenow')).toBe('0.85');
    expect(onChange).not.toHaveBeenCalled();
    // The next step starts from the value, not from an empty field.
    await user.click(screen.getByRole('button', { name: 'Increase Target' }));
    expect(value()).toBe(0.86);
  });

  it('shows the stored value when a typed one is off the grid', async () => {
    const user = userEvent.setup();
    const { value, spin } = setup(1.3, { min: 0.5, max: 1.5, step: 0.1 });

    await user.tripleClick(spin());
    await user.keyboard('125');
    await user.tab();

    // 125% rounds to 130%, which is stored already.
    expect(value()).toBe(1.3);
    await vi.waitFor(() => expect(spin().value).toBe('130%'));
  });

  it('shows a new value from outside, such as a failed save', async () => {
    const { setValue, spin } = setup(0.85);

    setValue(0.9);

    await vi.waitFor(() => expect(spin().value).toBe('90%'));
  });

  it('ignores the mouse wheel, so scrolling the page changes nothing', () => {
    const { value, spin } = setup(0.85);
    spin().focus();

    fireEvent.wheel(spin(), { deltaY: -100 });
    flush();

    expect(value()).toBe(0.85);
    expect(spin().value).toBe('85%');
  });

  it('changes nothing while disabled and leaves the Tab order', async () => {
    const user = userEvent.setup();
    const { value, spin } = setup(0.85, { disabled: true });

    expect(spin().getAttribute('aria-disabled')).toBe('true');
    await user.tab();
    expect(document.activeElement).not.toBe(spin());
    spin().focus();
    await user.keyboard('{ArrowUp}{PageUp}');
    expect(value()).toBe(0.85);
  });
});
