import { createRouter, memoryHistory } from '@solidjs/router';
import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { Frame } from './Frame';

// jsdom does not lay out pages; the router scrolls to a same-page link's target.
beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
});

function renderFrame(path: string) {
  const history = memoryHistory(path);
  const screenOf = (name: string) => () => <p>{name} screen</p>;
  const Router = createRouter({
    history,
    routes: [
      { path: '/', component: screenOf('Today') },
      { path: '/inbox', component: screenOf('Inbox') },
      { path: '/inbox/:id', component: screenOf('Inbox item') },
      { path: '/practice', component: screenOf('Practice') },
      { path: '*404', component: screenOf('Missing') },
    ],
  });
  renderTest(() => <Router>{(route) => <Frame>{route.children}</Frame>}</Router>);
  return history;
}

const main = () => screen.getByRole('main');

describe('Frame', () => {
  it('titles each screen by its section; a detail screen links back to its list', async () => {
    renderFrame('/inbox/abc');
    await screen.findByText('Inbox item screen');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Inbox');
    expect(screen.getByRole('link', { name: 'Back to Inbox' }).getAttribute('href')).toBe('/inbox');
  });

  it('titles an unknown address Orbit, with no way back', async () => {
    renderFrame('/nowhere');
    await screen.findByText('Missing screen');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Orbit');
    expect(screen.queryByRole('link', { name: /^Back/ })).toBeNull();
  });

  it('moves focus to the content with the skip link', async () => {
    renderFrame('/');
    await screen.findByText('Today screen');

    await userEvent.click(screen.getByRole('link', { name: 'Skip to content' }));
    expect(document.activeElement).toBe(main());
  });

  it('moves focus to the new screen after navigation', async () => {
    const history = renderFrame('/');
    await screen.findByText('Today screen');

    const [inboxTab] = screen.getAllByRole('link', { name: 'Inbox' });
    if (!inboxTab) throw new Error('No Inbox link');
    await userEvent.click(inboxTab);

    expect(await screen.findByText('Inbox screen')).toBeTruthy();
    expect(history.get()).toBe('/inbox');
    expect(document.activeElement).toBe(main());
  });

  it('shows practice alone, without the header or navigation', async () => {
    renderFrame('/practice');
    await screen.findByText('Practice screen');
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('banner')).toBeNull();
  });
});
