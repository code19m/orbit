import { createRouter, useLocation } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { type Accessor, Errored, Loading, lazy, Show } from 'solid-js';
import { readConfig } from '~/data/config';
import { createDevicePrefs, createOnline } from '~/platform';
import { Banner, Button, ToastRegion } from '~/ui';
import { Frame } from './Frame';
import { routes } from './routes';
import { PageSkeleton, StartFailed } from './states';

/** Development-only component gallery, opened with `?gallery`. Not part of production builds. */
const Gallery = import.meta.env.DEV ? lazy(() => import('./dev/Gallery')) : null;

/**
 * Everything that needs Firebase loads after the first paint, in its own chunks: the frame
 * shows at once, and the first route stays within its JavaScript budget (architecture.md §9).
 */
const Gate = lazy(() => import('./Gate'));
const SetupNeeded = lazy(() => import('./SetupNeeded'));

/** A new version of the app, waiting in the service worker (ADR 0008). */
export interface UpdateState {
  ready: Accessor<boolean>;
  /** Switches to the new version and reloads the page. */
  apply: () => void;
}

const Router = createRouter({ routes });

export function App(props: { update?: UpdateState | undefined }) {
  if (Gallery && new URLSearchParams(location.search).has('gallery')) return <Gallery />;
  return <Router>{(route) => <Root update={props.update}>{route.children}</Root>}</Router>;
}

function Root(props: { update?: UpdateState | undefined; children?: JSX.Element }) {
  const online = createOnline();
  const prefs = createDevicePrefs();
  const config = readConfig(import.meta.env);
  const location = useLocation();

  /** The notices under the header (screens.md §2). Never the update during practice. */
  const banners = () => (
    <>
      <Show when={props.update?.ready() && location.pathname !== '/practice'}>
        <Banner
          icon="refresh"
          action={
            <Button size="small" variant="secondary" onClick={() => props.update?.apply()}>
              Reload
            </Button>
          }
        >
          A new version of Orbit is ready.
        </Banner>
      </Show>
      <Show when={!online()}>
        <Banner icon="wifi-off">
          No connection. Orbit will continue when you are back online.
        </Banner>
      </Show>
    </>
  );

  // The configuration is read once at build time; it never changes while the app runs.
  if (!config.ok) {
    return (
      <Loading>
        <SetupNeeded missing={config.missing} />
      </Loading>
    );
  }
  const ready = config.config;

  return (
    <>
      <Errored
        fallback={(error, reset) => (
          <Frame banners={banners()}>
            <StartFailed error={error()} onRetry={reset} />
          </Frame>
        )}
      >
        <Loading
          fallback={
            <Frame banners={banners()}>
              <PageSkeleton />
            </Frame>
          }
        >
          <Gate config={ready} online={online} prefs={prefs} banners={banners}>
            {props.children}
          </Gate>
        </Loading>
      </Errored>
      <ToastRegion />
    </>
  );
}
