import { defineRoutes } from '@solidjs/router';
import { lazy } from 'solid-js';
import { NotFound } from './states';

declare module '@solidjs/router' {
  interface RouteInfo {
    /**
     * The address matches no screen. The page names itself, so the frame's title is not the
     * page's heading.
     */
    notFound?: boolean;
  }
}

/**
 * The screens (architecture.md §4, Routes). Each one is its own chunk, loaded when it is
 * first opened. Sign-in is not a route: the app shows it in place of any screen while
 * signed out, so the address (a shared link, `/capture?…`) still works after signing in.
 */
export const routes = defineRoutes([
  { path: '/', component: lazy(() => import('~/features/today'), { export: 'Today' }) },
  {
    path: '/capture',
    component: lazy(() => import('~/features/capture'), { export: 'ShareTarget' }),
  },
  {
    path: '/practice',
    component: lazy(() => import('~/features/practice'), { export: 'Practice' }),
  },
  { path: '/inbox', component: lazy(() => import('~/features/inbox'), { export: 'Inbox' }) },
  {
    path: '/inbox/:id',
    component: lazy(() => import('~/features/inbox'), { export: 'InboxItem' }),
  },
  {
    path: '/library',
    component: lazy(() => import('~/features/library'), { export: 'Library' }),
  },
  {
    path: '/library/:id',
    component: lazy(() => import('~/features/library'), { export: 'LibraryItem' }),
  },
  {
    path: '/settings',
    component: lazy(() => import('~/features/settings'), { export: 'Settings' }),
  },
  { path: '*404', component: NotFound, info: { notFound: true } },
]);
