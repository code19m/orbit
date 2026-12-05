import { useLocation, useNavigate } from '@solidjs/router';
import { createEffect, createMemo, createSignal, Match, onCleanup, Show, Switch } from 'solid-js';
import { captureItem, removeItem } from '~/data/items';
import { fromShare, type SharedCapture } from '~/domain/capture';
import { needsConnection, SAVE_FAILED, UNDO_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { Button, ButtonLink, Surface, showToast } from '~/ui';
import styles from './ShareTarget.module.css';

/** The query the manifest's share_target sends (vite.config.ts). */
const SHARE_PARAMS = ['title', 'text', 'url'] as const;

interface Saved {
  id: string;
  text: string;
}

/** What became of the share. It lives in the history entry, so a reload shows it again. */
type Outcome = ({ status: 'saved' } & Saved) | { status: 'undone' };

/** What the page shows: the outcome, or where the save is. */
type View = Outcome | { status: 'empty' | 'offline' | 'failed' | 'saving' };

const TITLES: Readonly<Record<View['status'], string>> = {
  saved: 'Saved to your Inbox.',
  undone: 'Removed from your Inbox.',
  empty: 'There was nothing to save in what you shared.',
  offline: needsConnection('Saving'),
  failed: SAVE_FAILED,
  saving: 'Saving to your Inbox.',
};

/** The outcome kept in a history entry; anything else (an older shape) reads as none. */
function readOutcome(state: unknown): Outcome | null {
  const share = (state as { share?: unknown } | null)?.share as Partial<Outcome> | undefined;
  if (share?.status === 'undone') return { status: 'undone' };
  if (share?.status === 'saved' && typeof share.id === 'string' && typeof share.text === 'string') {
    return { status: 'saved', id: share.id, text: share.text };
  }
  return null;
}

/**
 * Shares saved or being saved while this page is open, by account and query. Showing the same
 * share again (the screen made again, the Back button) waits for the first save instead of
 * saving a second time. A failed save is forgotten, so Try again saves anew.
 */
const saves = new Map<string, Promise<Saved>>();

/**
 * The share target (screens.md §5): another app shares text or a page to `/capture?title&text
 * &url`. It is saved once, at once, with the page as the source. After saving, the query
 * leaves the address, so a reload or Back shows the result instead of saving again. Offline,
 * the page waits and saves when the connection returns.
 */
export function ShareTarget() {
  const app = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const [failed, setFailed] = createSignal(false);
  const [undoing, setUndoing] = createSignal(false);
  // The query this view's save is for; read by the effect, not shown.
  let started: string | null = null;
  let undoInFlight = false;
  let gone = false;
  onCleanup(() => {
    gone = true;
  });

  const outcome = createMemo(() => readOutcome(location.state));
  const shared = createMemo((): SharedCapture | null => {
    const params = new URLSearchParams(location.search);
    if (!SHARE_PARAMS.some((name) => params.has(name))) return null;
    return fromShare({
      title: params.get('title') ?? undefined,
      text: params.get('text') ?? undefined,
      url: params.get('url') ?? undefined,
    });
  });

  const show = (next: Outcome) => navigate('/capture', { replace: true, state: { share: next } });

  const startSave = (key: string, capture: SharedCapture): Promise<Saved> => {
    const context = capture.source ? { source: capture.source } : undefined;
    const save = captureItem(
      app.store,
      { text: capture.text, source: 'share', context },
      app.now(),
    ).then((id) => ({ id, text: capture.text }));
    saves.set(key, save);
    save.catch(() => {
      if (saves.get(key) === save) saves.delete(key);
    });
    return save;
  };

  createEffect(
    () => ({
      capture: outcome() ? null : shared(),
      query: location.search,
      ready: app.online() && !failed(),
    }),
    ({ capture, query, ready }) => {
      if (capture === null || !ready || started === query) return;
      started = query;
      const key = `${app.store.uid}:${query}`;
      const save = saves.get(key) ?? startSave(key, capture);
      save.then(
        (saved) => {
          if (!gone) show({ status: 'saved', ...saved });
        },
        () => {
          started = null;
          // The learner left before it failed: the toast tells them, and Back tries again.
          if (gone) showToast({ message: SAVE_FAILED });
          else setFailed(true);
        },
      );
    },
  );

  const undo = async (id: string) => {
    if (undoInFlight || !app.online()) return;
    undoInFlight = true;
    setUndoing(true);
    try {
      await removeItem(app.store, id);
      if (!gone) show({ status: 'undone' });
    } catch {
      showToast({ message: UNDO_FAILED });
    } finally {
      undoInFlight = false;
      setUndoing(false);
    }
  };

  const view = createMemo((): View => {
    const done = outcome();
    if (done) return done;
    if (shared() === null) return { status: 'empty' };
    if (!app.online()) return { status: 'offline' };
    return failed() ? { status: 'failed' } : { status: 'saving' };
  });
  const savedItem = () => {
    const current = view();
    return current.status === 'saved' ? current : null;
  };

  return (
    <Surface as="section" class={styles.page}>
      {/* One live region for every state, so each change is announced. */}
      <div
        class={styles.status}
        role="status"
        aria-busy={view().status === 'saving' ? 'true' : undefined}
      >
        <p class={styles.title}>{TITLES[view().status]}</p>
        <Show when={savedItem()}>{(saved) => <p class={styles.text}>{saved().text}</p>}</Show>
        <Show when={view().status === 'offline'}>
          <p class={styles.detail}>Orbit saves it when you are back online.</p>
        </Show>
      </div>

      <Switch>
        <Match when={savedItem()}>
          {(saved) => (
            <div class={styles.actions}>
              <ButtonLink href="/inbox" icon="inbox">
                Open Inbox
              </ButtonLink>
              <Button
                variant="secondary"
                icon="undo"
                busy={undoing()}
                disabled={!app.online()}
                onClick={() => undo(saved().id)}
              >
                Undo
              </Button>
              <Show when={!app.online()}>
                <p class={styles.hint}>{needsConnection('Undo')}</p>
              </Show>
            </div>
          )}
        </Match>
        <Match when={view().status === 'failed'}>
          <div class={styles.actions}>
            <Button variant="secondary" icon="refresh" onClick={() => setFailed(false)}>
              Try again
            </Button>
          </div>
        </Match>
        <Match when={view().status === 'undone' || view().status === 'empty'}>
          <div class={styles.actions}>
            <ButtonLink href="/" variant="secondary" icon="home">
              Go to Today
            </ButtonLink>
          </div>
        </Match>
      </Switch>
    </Surface>
  );
}
