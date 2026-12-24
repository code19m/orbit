import { useLocation, useNavigate } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, Errored, Loading, onCleanup } from 'solid-js';
import type { AiClient } from '~/ai/client';
import { createFakeClient } from '~/ai/fake';
import { createGeminiClient } from '~/ai/gemini';
import type { Account } from '~/data/auth';
import type { Services } from '~/data/firebase';
import type { Settings } from '~/domain/settings';
import { CaptureSheet } from '~/features/capture';
import { Failed, Waiting } from '~/features/common';
import { AppContext } from '~/features/context';
import { LibraryProvider } from '~/features/library-session';
import { Shortcuts } from '~/features/shortcuts';
import type { Connection, DevicePrefs } from '~/platform';
import { clearToasts } from '~/ui';
import { startDrafting } from './drafting';
import { Frame } from './Frame';
import type { Saves } from './saves';
import { createAppServices } from './services';
import { PageSkeleton } from './states';
import { followTheme } from './theme';
import { startTopicCleanUp } from './topic-clean-up';

/** How long the fake AI takes, so tests see the working states. */
const FAKE_AI_DELAY_MS = 400;

/** Gemini through Firebase AI Logic; the fake for end-to-end tests (`VITE_AI=fake`). */
function createAi(): AiClient {
  return import.meta.env.VITE_AI === 'fake'
    ? createFakeClient({ delayMs: FAKE_AI_DELAY_MS })
    : createGeminiClient();
}

export interface SignedInProps {
  firebase: Services;
  /** Fixed for this app: another account gets a new one. */
  uid: string;
  account: Accessor<Account>;
  connection: Connection;
  prefs: DevicePrefs;
  banners: (saves?: Pick<Saves, 'unsaved' | 'failing'>) => JSX.Element;
  children?: JSX.Element;
}

/** The app for one signed-in account: shared services, the draft worker and the frame. */
export default function SignedIn(props: SignedInProps) {
  const [shownTheme, setShownTheme] = createSignal<Settings['theme']>();
  const navigate = useNavigate();
  const app = createAppServices({
    firebase: props.firebase,
    uid: props.uid,
    account: props.account,
    connection: props.connection,
    prefs: props.prefs,
    ai: createAi(),
    showTheme: (theme) => setShownTheme(theme),
    openInbox: (itemId) =>
      navigate(itemId === undefined ? '/inbox' : `/inbox/${encodeURIComponent(itemId)}`),
  });
  startDrafting(app);
  startTopicCleanUp(app);
  // A toast's Undo writes to this account: it must not outlive the sign-out.
  onCleanup(clearToasts);
  followTheme(shownTheme, () => app.settings().theme);

  const location = useLocation();
  const readyCount = createMemo(
    () => app.inbox().filter((item) => item.draft.state === 'ready').length,
  );
  // The capture sheet opens from the Frame's Capture buttons and from ⌘K or C (screens.md §5).
  const [capturing, setCapturing] = createSignal(false);
  const capture = () => setCapturing(true);

  return (
    <AppContext value={app}>
      <Frame
        account={props.account()}
        inboxCount={readyCount}
        onCapture={capture}
        banners={props.banners(app.saves)}
      >
        {/* The Library's listeners stay open while signed in (architecture.md §3, reads). */}
        <LibraryProvider>
          <Errored
            fallback={(error, reset) => (
              <Failed
                title="Could not open this screen."
                error={error()}
                online={app.online()}
                onRetry={reset}
              />
            )}
          >
            {/* A new screen shows its skeleton while it loads; updates keep the screen. */}
            <Loading
              fallback={
                <Waiting>
                  <PageSkeleton />
                </Waiting>
              }
              on={location.pathname}
            >
              {props.children}
            </Loading>
          </Errored>
        </LibraryProvider>
      </Frame>
      <CaptureSheet open={capturing()} onOpenChange={setCapturing} />
      <Shortcuts onCapture={capture} />
    </AppContext>
  );
}
