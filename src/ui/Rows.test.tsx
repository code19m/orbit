import { screen, within } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderTest } from '~/test/render';
import { Row, Rows, RowsSkeleton, RowValue } from './Rows';

describe('Rows', () => {
  it('makes the whole row one link, with the footer outside it', async () => {
    const onRetry = vi.fn();
    renderTest(() => (
      <Rows label="Inbox items">
        <Row
          href="#regard"
          title="regard"
          description="The AI could not write this card."
          values={<RowValue>Tomorrow</RowValue>}
          footer={
            <button type="button" onClick={onRetry}>
              Try again
            </button>
          }
        />
      </Rows>
    ));
    const row = within(screen.getByRole('list', { name: 'Inbox items' })).getByRole('listitem');
    const link = within(row).getByRole('link');
    expect(link.getAttribute('href')).toBe('#regard');
    for (const text of ['regard', 'The AI could not write this card.', 'Tomorrow']) {
      expect(within(link).getByText(text)).toBeTruthy();
    }

    const retry = within(row).getByRole('button', { name: 'Try again' });
    expect(link.contains(retry)).toBe(false);
    await userEvent.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('shows a row that leads nowhere without a link', () => {
    renderTest(() => (
      <Rows label="Topics">
        <Row title="English" />
      </Rows>
    ));
    expect(screen.getByRole('listitem').textContent).toBe('English');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('hides rows on their way from screen readers', () => {
    renderTest(() => <RowsSkeleton count={3} />);
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(
      document.querySelector('[aria-hidden="true"]')?.firstElementChild?.children,
    ).toHaveLength(3);
  });
});
