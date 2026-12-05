import { createRouter, memoryHistory } from '@solidjs/router';
import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import { renderTest } from '~/test/render';
import { failOnStrictReads } from '~/test/strict-reads';
import { Frame } from './Frame';
import { routes } from './routes';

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
    ],
  });
  renderTest(() => <Router>{(route) => <Frame>{route.children}</Frame>}</Router>);
  return history;
}

/** The frame with the app's own routes, for an address that no screen has. */
function renderMissing(path: string) {
  const Router = createRouter({ history: memoryHistory(path), routes });
  renderTest(() => <Router>{(route) => <Frame>{route.children}</Frame>}</Router>);
}

const main = () => screen.getByRole('main');

describe('Frame', () => {
  it('titles each screen by its section; a detail screen links back to its list', async () => {
    renderFrame('/inbox/abc');
    await screen.findByText('Inbox item screen');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Inbox');
    expect(screen.getByRole('link', { name: 'Back to Inbox' }).getAttribute('href')).toBe('/inbox');
  });

  describe('at an address with no screen', () => {
    failOnStrictReads();

    it('makes "This page does not exist." the only h1, under a header that says Orbit', async () => {
      renderMissing('/nowhere');
      const heading = await screen.findByRole('heading', { level: 1 });
      expect(heading.textContent).toBe('This page does not exist.');
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getByRole('banner').textContent).toContain('Orbit');
    });

    it('does not name a section or lead back to it when the address only starts like one', async () => {
      renderMissing('/settings/nowhere');
      const heading = await screen.findByRole('heading', { level: 1 });
      expect(heading.textContent).toBe('This page does not exist.');
      expect(screen.getByRole('banner').textContent).not.toContain('Settings');
      expect(screen.queryByRole('link', { name: /^Back/ })).toBeNull();
    });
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
