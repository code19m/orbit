import { useLocation, useNavigate } from '@solidjs/router';
import { createEffect, createMemo, createSignal, Match, onCleanup, Show, Switch } from 'solid-js';
import { captureOnce, newItemId, removeItem } from '~/data/items';
import { fromShare, type SharedCapture } from '~/domain/capture';
import { needsConnection, SAVE_FAILED, UNDO_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { isAndroid, isDirectAppLaunch } from '~/platform';
import { Button, ButtonLink, type IconName, Surface, showToast, Tile } from '~/ui';
import styles from './ShareTarget.module.css';

/** The query the manifest's share_target sends (vite.config.ts). */
const SHARE_PARAMS = ['title', 'text', 'url'] as const;

/** What was shared, with the account and the id of the item it becomes. */
interface Pending {
  uid: string;
  id: string;
  text: string;
  source?: string;
}

/**
 * Where the share is, kept in its history entry with the account it belongs to. On arrival the
 * share leaves the address, with an item id made on this device, before anything is written:
 * for `saving` when it looks like an Android share (see {@link ShareTarget}), and for `review`
 * otherwise, which waits for Save (architecture.md §6). A later visit to the entry
 * (a reload, Back) reads it from there: `saving` saves under the same id, which writes nothing
 * when the item exists, and the others only show where it is.
 */
type Outcome =
  | ({ status: 'review' } & Pending)
  | ({ status: 'saving' } & Pending)
  | { status: 'saved'; uid: string; id: string; text: string }
  | { status: 'undone'; uid: string };

type Saving = Extract<Outcome, { status: 'saving' }>;

/** What the page shows: the result, what waits for Save, or where the save is. */
type View =
  | Extract<Outcome, { status: 'review' | 'saved' | 'undone' }>
  | { status: 'empty' | 'offline' | 'failed' | 'saving' };

const TITLES: Readonly<Record<View['status'], string>> = {
  review: 'Save this to your Inbox?',
  saved: 'Saved to your Inbox.',
  undone: 'Removed from your Inbox.',
  empty: 'There was nothing to save in what you shared.',
  offline: needsConnection('Saving'),
  failed: SAVE_FAILED,
  saving: 'Saving to your Inbox.',
};

const ICONS: Readonly<Record<View['status'], IconName>> = {
  review: 'inbox',
  saved: 'check',
  undone: 'undo',
  empty: 'alert',
  offline: 'wifi-off',
  failed: 'alert',
  saving: 'inbox',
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
  if (status !== 'saving' && status !== 'review') return null;
  if (isText(source)) return { status, uid, id, text, source };
  return source === undefined ? { status, uid, id, text } : null;
}

/**
 * The share target (screens.md §5): another app shares text or a page to `/capture?title&text
 * &url`. It is saved with the page as the source, and once only (see {@link Outcome}). Any site
 * can link to this address, so it saves at once only on Android, in the installed app opened
 * with no referrer, as a share opens it; everywhere else it waits for Save. On a laptop, Chrome
 * opens links in the installed app, so a link there would look like a share. On Android, a link
 * tapped in another app can still open the installed app and save at once (architecture.md §6).
 * Offline, the page waits and saves when the connection returns.
 */
export function ShareTarget() {
  const app = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const uid = app.store.uid;
  // How the page was opened; it stays so while the page is open.
  const direct = isAndroid() && isDirectAppLaunch();
  const [failed, setFailed] = createSignal(false);
  const [undoing, setUndoing] = createSignal(false);
  // The item this view is saving; read by the effect, not shown.
  let started: string | null = null;
  let undoInFlight = false;
  let gone = false;
  // The line that says where the share is. Set by its ref before any button can be pressed.
  let title: HTMLParagraphElement | undefined;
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

  /**
   * Save, Try again and Undo take their own button away. Focus then goes to the line that says
   * how it went, unless the learner moved it since `from` had it.
   */
  const focusTitle = (from: Element | null = document.activeElement) => {
    const active = document.activeElement;
    if (active === from || active === document.body) title?.focus();
  };

  // Arrival: the share moves from the address into its history entry, with its item id.
  createEffect(
    () => (outcome() ? null : shared()),
    (capture) => {
      if (capture === null) return;
      const { text, source } = capture;
      const id = newItemId(app.store);
      const pending: Pending = source ? { uid, id, text, source } : { uid, id, text };
      show(direct ? { status: 'saving', ...pending } : { status: 'review', ...pending });
    },
  );

  // Save, on a share that waits for it. Pressed twice, it saves under the same id.
  const confirm = () => {
    const current = outcome();
    if (current?.status !== 'review') return;
    show({ ...current, status: 'saving' });
    focusTitle();
  };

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
    const from = document.activeElement;
    try {
      await removeItem(app.store, id);
      if (gone) return;
      show({ status: 'undone', uid });
      focusTitle(from);
    } catch {
      showToast({ message: UNDO_FAILED });
    } finally {
      undoInFlight = false;
      setUndoing(false);
    }
  };

  const view = createMemo((): View => {
    const done = outcome();
    if (done?.status === 'saved' || done?.status === 'undone' || done?.status === 'review') {
      return done;
    }
    if (done === null && shared() === null) return { status: 'empty' };
    if (!app.online()) return { status: 'offline' };
    return failed() ? { status: 'failed' } : { status: 'saving' };
  });
  const savedItem = () => {
    const current = view();
    return current.status === 'saved' ? current : null;
  };
  const review = () => {
    const current = view();
    return current.status === 'review' ? current : null;
  };

  return (
    <Surface as="section" class={styles.page}>
      {/* One live region for every state, so each change is announced. */}
      <div
        class={styles.status}
        role="status"
        aria-busy={view().status === 'saving' ? 'true' : undefined}
      >
        <Tile
          icon={ICONS[view().status]}
          tone={view().status === 'saved' ? 'accent' : 'quiet'}
          busy={view().status === 'saving'}
          class={styles.tile}
        />
        <p
          ref={(node: HTMLParagraphElement) => {
            title = node;
          }}
          class={styles.title}
          tabindex={-1}
        >
          {TITLES[view().status]}
        </p>
        <Show when={savedItem()}>{(saved) => <p class={styles.text}>{saved().text}</p>}</Show>
        <Show when={review()}>
          {(waiting) => (
            <>
              <p class={styles.text}>{waiting().text}</p>
              <Show when={waiting().source}>
                {(source) => <p class={styles.source}>Source: {source()}</p>}
              </Show>
              <p class={styles.detail}>
                Orbit saves by itself only what you share from another app.
              </p>
            </>
          )}
        </Show>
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
        <Match when={review()}>
          <div class={styles.actions}>
            <Button disabled={!app.online()} onClick={confirm}>
              Save
            </Button>
            <ButtonLink href="/" variant="secondary" icon="home">
              Go to Today
            </ButtonLink>
            <Show when={!app.online()}>
              <p class={styles.hint}>{needsConnection('Saving')}</p>
            </Show>
          </div>
        </Match>
        <Match when={view().status === 'failed'}>
          <div class={styles.actions}>
            <Button
              variant="secondary"
              icon="refresh"
              onClick={() => {
                setFailed(false);
                focusTitle();
              }}
            >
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
