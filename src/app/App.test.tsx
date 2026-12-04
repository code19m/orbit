import { screen } from '@testing-library/dom';
import { describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { App } from './App';

describe('App', () => {
  it('renders the app name as the page heading', () => {
    renderTest(() => <App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Orbit' })).toBeTruthy();
  });
});
