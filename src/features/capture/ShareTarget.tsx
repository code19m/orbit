import { useLocation, useNavigate } from '@solidjs/router';
import { createEffect, createMemo, Match, Show, Switch } from 'solid-js';
import { newItemId } from '~/data/items';
import { fromShare, type SharedCapture } from '~/domain/capture';
import { useApp } from '~/features/context';
import { isAndroid, isDirectAppLaunch } from '~/platform';
import { Button, ButtonLink, type IconName, Surface, Tile } from '~/ui';
import styles from './ShareTarget.module.css';

/** The query the manifest's share_target sends (vite.config.ts). */
const SHARE_PARAMS = ['title', 'text', 'url'] as const;

/**
 * Where the share is, kept in its history entry with the account it belongs to. On arrival the
 * share leaves the address, with an item id made on this device: it is saved at once when it
 * looks like an Android share (see {@link ShareTarget}), and otherwise waits for Save (`review`,
 * architecture.md §6). A later visit to the entry (a reload, Back) reads it from there, so
 * nothing is saved twice.
 */
type Outcome =
  | ({ status: 'review'; uid: string; id: string } & SharedCapture)
  | { status: 'saved'; uid: string; id: string; text: string }
  | { status: 'undone'; uid: string };

/** What the page shows: the result, or what waits for Save. */
type View = Outcome | { status: 'arriving' | 'empty' };

const TITLES: Readonly<Record<View['status'], string>> = {
  // Lasts until the share is in its history entry, less than a frame.
  arriving: '',
  review: 'Save this to your Inbox?',
  saved: 'Saved to your Inbox.',
  undone: 'Removed from your Inbox.',
  empty: 'There was nothing to save in what you shared.',
};
const SAVED_HERE = 'Saved on this device until you are back online.';

const ICONS: Readonly<Record<View['status'], IconName>> = {
  arriving: 'inbox',
  review: 'inbox',
  saved: 'check',
  undone: 'undo',
  empty: 'alert',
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
  if (status !== 'review') return null;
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
 */
export function ShareTarget() {
  const app = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const uid = app.store.uid;
  // How the page was opened; it stays so while the page is open.
  const direct = isAndroid() && isDirectAppLaunch();
  // The line that says where the share is. Set by its ref before any button can be pressed.
  let title: HTMLParagraphElement | undefined;
  // Read by the handler: the history entry changes only after the next flush.
  let savedId: string | undefined;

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

  const save = (id: string, { text, source }: SharedCapture) => {
    if (id === savedId) return;
    savedId = id;
    const context = source ? { source } : undefined;
    void app.save({ kind: 'capture', itemId: id, capture: { text, source: 'share', context } });
    show({ status: 'saved', uid, id, text });
  };

  // Arrival: the share leaves the address, saved or waiting for Save.
  createEffect(
    () => (outcome() ? null : shared()),
    (capture) => {
      if (capture === null) return;
      const id = newItemId(app.store);
      if (direct) save(id, capture);
      else show({ status: 'review', uid, id, ...capture });
    },
  );

  // Save and Undo take their own button away: focus goes to the line that says how it went.
  const confirm = () => {
    const current = outcome();
    if (current?.status !== 'review') return;
    save(current.id, current);
    title?.focus();
  };
  const undo = (itemId: string) => {
    void app.save({ kind: 'uncapture', itemId });
    show({ status: 'undone', uid });
    title?.focus();
  };

  const view = createMemo((): View => {
    const kept = outcome();
    if (kept !== null) return kept;
    const capture = shared();
    if (capture === null) return { status: 'empty' };
    return direct ? { status: 'arriving' } : { status: 'review', uid, id: '', ...capture };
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
      <div class={styles.status} role="status">
        <Tile
          icon={ICONS[view().status]}
          tone={view().status === 'saved' ? 'accent' : 'quiet'}
          class={styles.tile}
        />
        <p
          ref={(node: HTMLParagraphElement) => {
            title = node;
          }}
          class={styles.title}
          tabindex={-1}
        >
          {savedItem() && !app.online() ? SAVED_HERE : TITLES[view().status]}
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
      </div>

      <Switch>
        <Match when={savedItem()}>
          {(saved) => (
            <div class={styles.actions}>
              <ButtonLink href="/inbox" icon="inbox">
                Open Inbox
              </ButtonLink>
              <Button variant="secondary" icon="undo" onClick={() => undo(saved().id)}>
                Undo
              </Button>
            </div>
          )}
        </Match>
        <Match when={review()}>
          <div class={styles.actions}>
            <Button onClick={confirm}>Save</Button>
            <ButtonLink href="/" variant="secondary" icon="home">
              Go to Today
            </ButtonLink>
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
