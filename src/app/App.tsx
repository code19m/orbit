import { createRouter, useLocation } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { Errored, Loading, lazy, Show } from 'solid-js';
import { readConfig } from '~/data/config';
// The first route imports modules directly, not through the ~/ui or ~/platform index: an
// index pulls whatever lazy screens use from it into the entry chunk (architecture.md §9).
import { createOnline } from '~/platform/connectivity';
import { createDevicePrefs } from '~/platform/prefs';
import { Banner } from '~/ui/Banner';
import { Button } from '~/ui/Button';
import { ToastRegion } from '~/ui/Toast';
import { Frame } from './Frame';
import { routes } from './routes';
import { PageSkeleton, StartFailed } from './states';
import type { UpdateState } from './update';

/** Development-only component gallery, opened with `?gallery`. Not part of production builds. */
const Gallery = import.meta.env.DEV ? lazy(() => import('./dev/Gallery')) : null;

/**
 * Everything that needs Firebase loads after the first paint, in its own chunks: the frame
 * shows at once, and the first route stays within its JavaScript budget (architecture.md §9).
 */
const Gate = lazy(() => import('./Gate'));
const SetupNeeded = lazy(() => import('./SetupNeeded'));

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
