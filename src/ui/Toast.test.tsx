import { screen, waitFor } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderTest } from '~/test/render';
import { showToast, ToastRegion } from './Toast';

describe('Toast', () => {
  it('shows the message and closes after its action runs', async () => {
    const onAction = vi.fn();
    renderTest(() => <ToastRegion />);

    showToast({ message: 'Moved to Library.', action: { label: 'Undo', onAction } });

    const message = await screen.findByText('Moved to Library.');
    // Announced politely: it must not interrupt what a screen reader is saying.
    expect(message.closest('[aria-live]')?.getAttribute('aria-live')).toBe('polite');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onAction).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText('Moved to Library.')).toBeNull());
  });
});
