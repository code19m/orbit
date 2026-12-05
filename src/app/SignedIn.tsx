import { useLocation } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  Errored,
  Loading,
  onCleanup,
} from 'solid-js';
import type { AiClient } from '~/ai/client';
import { createFakeClient } from '~/ai/fake';
import { createGeminiClient } from '~/ai/gemini';
import type { Account } from '~/data/auth';
import type { Services } from '~/data/firebase';
import type { Settings } from '~/domain/settings';
import { CaptureSheet } from '~/features/capture';
import { AppContext } from '~/features/context';
import { Shortcuts } from '~/features/shortcuts';
import type { DevicePrefs } from '~/platform';
import { clearToasts } from '~/ui';
import { startDrafting } from './drafting';
import { Frame } from './Frame';
import { createAppServices } from './services';
import { PageSkeleton, ScreenFailed } from './states';
import { applyTheme } from './theme';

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
  online: Accessor<boolean>;
  prefs: DevicePrefs;
  banners: () => JSX.Element;
  children?: JSX.Element;
}

/** The app for one signed-in account: shared services, the draft worker and the frame. */
export default function SignedIn(props: SignedInProps) {
  const [shownTheme, setShownTheme] = createSignal<Settings['theme']>();
  const app = createAppServices({
    firebase: props.firebase,
    uid: props.uid,
    account: props.account,
    online: props.online,
    prefs: props.prefs,
    ai: createAi(),
    showTheme: (theme) => setShownTheme(theme),
  });
  startDrafting(app);
  // A toast's Undo writes to this account: it must not outlive the sign-out.
  onCleanup(clearToasts);
  // One place applies the theme. Settings shows a choice before it is stored; the memo then
  // ignores the stored settings catching up, so each new theme is applied once. (An effect
  // alone runs again whenever its sources change, even to the same theme.)
  const theme = createMemo(() => shownTheme() ?? app.settings().theme);
  createEffect(theme, (value) => applyTheme(value));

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
        banners={props.banners()}
      >
        <Errored fallback={(error, reset) => <ScreenFailed error={error()} onRetry={reset} />}>
          {/* A new screen shows its skeleton while it loads; updates keep the screen. */}
          <Loading fallback={<PageSkeleton />} on={location.pathname}>
            {props.children}
          </Loading>
        </Errored>
      </Frame>
      <CaptureSheet open={capturing()} onOpenChange={setCapturing} />
      <Shortcuts onCapture={capture} />
    </AppContext>
  );
}
