import { createRouter } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { Errored, Loading, lazy } from 'solid-js';
import { readConfig } from '~/data/config';
import { Failed } from '~/features/common';
import { createConnection, createDevicePrefs } from '~/platform';
import { ToastRegion } from '~/ui';
import { Frame } from './Frame';
import { Notices } from './Notices';
import { routes } from './routes';
import type { SignedInProps } from './SignedIn';
import { PageSkeleton } from './states';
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
  const connection = createConnection();
  const prefs = createDevicePrefs();
  const config = readConfig(import.meta.env);

  const banners: SignedInProps['banners'] = (saves) => (
    <Notices update={props.update} connection={connection} saves={saves} />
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
            <Failed
              title="Orbit could not start."
              error={error()}
              online={connection.online()}
              onRetry={reset}
            />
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
          <Gate config={ready} connection={connection} prefs={prefs} banners={banners}>
            {props.children}
          </Gate>
        </Loading>
      </Errored>
      <ToastRegion />
    </>
  );
}
