import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { createSignal, flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { ListEditor } from './ListEditor';
import { TextField } from './TextField';

function setup(start: string[], limits: { min?: number; max?: number; disabled?: boolean } = {}) {
  const [items, setItems] = createSignal(start);
  renderTest(() => (
    <ListEditor
      label="Examples"
      items={items()}
      onChange={setItems}
      create={() => ''}
      itemLabel={(index) => `Example ${index + 1}`}
      addLabel="Add an example"
      min={limits.min}
      max={limits.max}
      disabled={limits.disabled}
    >
      {(item, index, set) => (
        <TextField label={`Example ${index() + 1}`} value={item()} onChange={set} />
      )}
    </ListEditor>
  ));
  const field = (n: number) => screen.getByRole('textbox', { name: `Example ${n}` });
  const button = (name: string) => screen.getByRole('button', { name });
  return { items, setItems, field, button };
}

describe('ListEditor', () => {
  it('edits an entry in place, and typing keeps focus in its field', async () => {
    const { items, field } = setup(['One.', 'Two.']);
    const second = field(2);

    await userEvent.type(second, ' More');

    expect(items()).toEqual(['One.', 'Two. More']);
    expect(document.activeElement).toBe(second);
    expect(screen.getByRole('list', { name: 'Examples' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Example 2' }).contains(second)).toBe(true);
  });

  it('adds an entry at the end and moves focus into it, up to the most', async () => {
    const { items, field, button } = setup(['One.'], { max: 2 });

    await userEvent.click(button('Add an example'));

    expect(items()).toEqual(['One.', '']);
    expect(document.activeElement).toBe(field(2));
    expect(screen.queryByRole('button', { name: 'Add an example' })).toBeNull();
  });

  it('moves an entry with its field, and focus follows it', async () => {
    const { items, field, button } = setup(['One.', 'Two.', 'Three.']);
    const two = field(2);

    await userEvent.click(button('Move Example 2 up'));

    expect(items()).toEqual(['Two.', 'One.', 'Three.']);
    // The same element moved: a field keeps its state wherever its entry goes.
    expect(field(1)).toBe(two);
    // At the top, Move up turned disabled: focus is on the entry's other button.
    expect(document.activeElement).toBe(button('Move Example 1 down'));
    expect((button('Move Example 1 up') as HTMLButtonElement).disabled).toBe(true);

    await userEvent.click(button('Move Example 1 down'));
    expect(items()).toEqual(['One.', 'Two.', 'Three.']);
    expect(document.activeElement).toBe(button('Move Example 2 down'));
    await userEvent.click(button('Move Example 2 down'));
    expect(items()).toEqual(['One.', 'Three.', 'Two.']);
    expect(document.activeElement).toBe(button('Move Example 3 up'));
    expect((button('Move Example 3 down') as HTMLButtonElement).disabled).toBe(true);
  });

  it('removes an entry; focus goes to the one that took its place, else to Add', async () => {
    const { items, button } = setup(['One.', 'Two.', 'Three.'], { min: 1 });

    await userEvent.click(button('Remove Example 2'));
    expect(items()).toEqual(['One.', 'Three.']);
    expect(document.activeElement).toBe(button('Remove Example 2'));

    await userEvent.click(button('Remove Example 2'));
    expect(items()).toEqual(['One.']);
    expect(document.activeElement).toBe(button('Add an example'));
    // The fewest entries: the last one cannot be removed.
    expect(screen.queryByRole('button', { name: 'Remove Example 1' })).toBeNull();
  });

  it('moves focus into the next entry when a removal reaches the fewest entries', async () => {
    const { items, field, button } = setup(['One.', 'Two.'], { min: 1 });

    await userEvent.click(button('Remove Example 1'));

    expect(items()).toEqual(['Two.']);
    expect(document.activeElement).toBe(field(1));
  });

  it('follows a list changed from outside, keeping its entries while the length stays', () => {
    const { setItems, field } = setup(['One.', 'Two.']);
    const second = field(2);
    second.focus();

    // Such as the same text arriving again as a new array: the field in use stays.
    setItems(['One.', 'Two!']);
    flush();
    expect(field(2)).toBe(second);
    expect(document.activeElement).toBe(second);
    expect((second as HTMLInputElement).value).toBe('Two!');

    setItems(['Uno.', 'Dos.', 'Tres.']);
    flush();
    expect((field(1) as HTMLInputElement).value).toBe('Uno.');
    expect((field(3) as HTMLInputElement).value).toBe('Tres.');
  });

  it('turns every control off while disabled', () => {
    const { button } = setup(['One.', 'Two.'], { disabled: true });
    for (const name of ['Move Example 2 up', 'Remove Example 1', 'Add an example']) {
      expect((button(name) as HTMLButtonElement).disabled).toBe(true);
    }
  });
});
