import { screen } from '@testing-library/dom';
import { createSignal, flush } from 'solid-js';
import { expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { Banner } from './Banner';

it('announces its text alone, not each change of the value beside it', () => {
  const [value, setValue] = createSignal<string | undefined>(undefined);
  renderTest(() => <Banner value={value()}>No connection</Banner>);
  const status = screen.getByRole('status');
  expect(status.textContent).toBe('No connection');

  setValue('2 changes to save');
  flush();
  expect(screen.getByText('2 changes to save')).toBeTruthy();
  expect(status.textContent).toBe('No connection');
});
