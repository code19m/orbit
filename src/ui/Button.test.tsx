import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderTest } from '~/test/render';
import { Button } from './Button';

describe('Button', () => {
  it('does not submit a surrounding form unless asked to', async () => {
    const onSubmit = vi.fn((event: SubmitEvent) => event.preventDefault());
    renderTest(() => (
      <form onSubmit={onSubmit}>
        <Button>Cancel</Button>
        <Button type="submit">Save</Button>
      </form>
    ));

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onSubmit).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('blocks presses while busy and keeps its name for screen readers', async () => {
    const onClick = vi.fn();
    renderTest(() => (
      <Button busy onClick={onClick}>
        Save
      </Button>
    ));

    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.getAttribute('aria-busy')).toBe('true');
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('keeps its shortcut out of its name', () => {
    renderTest(() => <Button shortcut="Space">Show answer</Button>);
    expect(screen.getByRole('button', { name: 'Show answer' }).textContent).toContain('Space');
  });
});
