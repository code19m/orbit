import { useLocation, useNavigate } from '@solidjs/router';
import { createEffect, createMemo, createSignal, Match, onCleanup, Show, Switch } from 'solid-js';
import { captureOnce, newItemId, removeItem } from '~/data/items';
import { fromShare, type SharedCapture } from '~/domain/capture';
import { needsConnection, SAVE_FAILED, UNDO_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { Button, ButtonLink, Surface, showToast } from '~/ui';
import styles from './ShareTarget.module.css';

/** The query the manifest's share_target sends (vite.config.ts). */
const SHARE_PARAMS = ['title', 'text', 'url'] as const;

/**
 * Where the share is, kept in its history entry with the account it belongs to. On arrival the
 * share leaves the address for `saving`, with an item id made on this device, before anything
 * is written. A later visit to the entry (a reload, Back) reads it from there: `saving` saves
 * under the same id, which writes nothing when the item exists, and the others only show the
 * result.
 */
type Outcome =
  | { status: 'saving'; uid: string; id: string; text: string; source?: string }
  | { status: 'saved'; uid: string; id: string; text: string }
  | { status: 'undone'; uid: string };

type Saving = Extract<Outcome, { status: 'saving' }>;

/** What the page shows: the result, or where the save is. */
type View =
  | Extract<Outcome, { status: 'saved' | 'undone' }>
  | { status: 'empty' | 'offline' | 'failed' | 'saving' };

const TITLES: Readonly<Record<View['status'], string>> = {
  saved: 'Saved to your Inbox.',
  undone: 'Removed from your Inbox.',
  empty: 'There was nothing to save in what you shared.',
  offline: needsConnection('Saving'),
  failed: SAVE_FAILED,
  saving: 'Saving to your Inbox.',
};

const isText = (value: unknown): value is string => typeof value === 'string';

/**
 * The outcome kept in a history entry. One of another account reads as none, so its Undo
 * never reaches this account's items; so does any other shape.
 */
function readOutcome(state: unknown, uid: string): Outcome | null {
  const share = (state as { share?: Record<string, unknown> } | null)?.share;
  if (share?.uid !== uid) return null;
  const { status, id, text, source } = share;
  if (status === 'undone') return { status, uid };
  if (!isText(id) || !isText(text)) return null;
  if (status === 'saved') return { status, uid, id, text };
  if (status !== 'saving') return null;
  if (isText(source)) return { status, uid, id, text, source };
  return source === undefined ? { status, uid, id, text } : null;
}

/**
 * The share target (screens.md §5): another app shares text or a page to `/capture?title&text
 * &url`. It is saved at once, with the page as the source, and once only (see
 * {@link Outcome}). Offline, the page waits and saves when the connection returns.
 */
export function ShareTarget() {
  const app = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const uid = app.store.uid;
  const [failed, setFailed] = createSignal(false);
  const [undoing, setUndoing] = createSignal(false);
  // The item this view is saving; read by the effect, not shown.
  let started: string | null = null;
  let undoInFlight = false;
  let gone = false;
  onCleanup(() => {
    gone = true;
  });

  const outcome = createMemo(() => readOutcome(location.state, uid));
  const shared = createMemo((): SharedCapture | null => {
    const params = new URLSearchParams(location.search);
    if (!SHARE_PARAMS.some((name) => params.has(name))) return null;
    return fromShare({
      title: params.get('title') ?? undefined,
      text: params.get('text') ?? undefined,
      url: params.get('url') ?? undefined,
    });
  });

  const show = (next: Outcome) =>
    navigate('/capture', { replace: true, scroll: false, state: { share: next } });

  // Arrival: the share moves from the address into its history entry, with its item id.
  createEffect(
    () => (outcome() ? null : shared()),
    (capture) => {
      if (capture === null) return;
      const { text, source } = capture;
      const id = newItemId(app.store);
      show(
        source ? { status: 'saving', uid, id, text, source } : { status: 'saving', uid, id, text },
      );
    },
  );

  const save = ({ id, text, source }: Saving) => {
    started = id;
    const context = source ? { source } : undefined;
    captureOnce(app.store, id, { text, source: 'share', context }, app.now()).then(
      () => {
        // Left meanwhile: the entry still says saving, and Back finds the item and writes nothing.
        if (!gone) show({ status: 'saved', uid, id, text });
      },
      () => {
        started = null;
        // Left meanwhile: the toast tells them, and Back tries again under the same id.
        if (gone) showToast({ message: SAVE_FAILED });
        else setFailed(true);
      },
    );
  };

  createEffect(
    () => {
      const current = outcome();
      return {
        saving: current?.status === 'saving' ? current : null,
        ready: app.online() && !failed(),
      };
    },
    ({ saving, ready }) => {
      if (saving !== null && ready && started !== saving.id) save(saving);
    },
  );

  const undo = async (id: string) => {
    if (undoInFlight || !app.online()) return;
    undoInFlight = true;
    setUndoing(true);
    try {
      await removeItem(app.store, id);
      if (!gone) show({ status: 'undone', uid });
    } catch {
      showToast({ message: UNDO_FAILED });
    } finally {
      undoInFlight = false;
      setUndoing(false);
    }
  };

  const view = createMemo((): View => {
    const done = outcome();
    if (done?.status === 'saved' || done?.status === 'undone') return done;
    if (done === null && shared() === null) return { status: 'empty' };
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
