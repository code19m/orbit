import { useNavigate } from '@solidjs/router';
import { createMemo, createUniqueId, flush, Show } from 'solid-js';
import { updateContent } from '~/data/items';
import type { Item, KindContent } from '~/data/schemas';
import { type CardContent, checkContent, sameContent } from '~/domain/edit';
import { CardEditor, CardView, fixCardHint, focusFirstIssue, KIND_LABELS } from '~/features/card';
import { needsConnection, SAVE_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { BottomBar, Button, Surface, showToast } from '~/ui';
import { createChoice } from './choice';
import styles from './LibraryItem.module.css';
import { useLibrary } from './session';

/** Messages from screens.md §11. */
const SAVED = 'Card saved.';
const DISCARDED = 'Changes discarded.';
/** Undo runs once the toast is gone, maybe from another screen: say where to finish by hand. */
const UNDO_SAVE_FAILED = 'Could not undo. You can edit the card in the Library.';
const SAVE_OFFLINE = needsConnection('Saving');

export interface ItemCardProps {
  item: Item;
  /** The item's content as stored, from its listener. */
  content: KindContent;
  /** The screen's hint about the connection, which Edit card points to while offline. */
  offlineHintId: string;
}

/**
 * An approved item's card (screens.md §8), and its edit. Edit card opens the card's fields in
 * its place, as in the Inbox (CardEditor), with Save and Cancel in a bar that stays in reach
 * while the fields scroll. The edit lives in the Library session, so it stays open while the
 * learner is on other screens. Save stores the card as checked and tidied (domain/edit.ts) and
 * shows it at once; Undo puts back the card the save replaced.
 */
export function ItemCard(props: ItemCardProps) {
  const app = useApp();
  const library = useLibrary();
  const navigate = useNavigate();
  const hintId = createUniqueId();
  let editButton: HTMLButtonElement | undefined;
  let fields: HTMLDivElement | undefined;
  // Read by the handlers: the signal shows a new value only after the next flush.
  let inFlight = false;
  // What the last save replaced, as stored, for its Undo.
  let replaced: KindContent | null = null;

  // The card as saved shows at once, before the item's listener reports it (choice.ts).
  const card = createChoice<KindContent>({
    stored: () => props.content,
    snapshot: () => props.item,
    write: async (next) => {
      replaced = await updateContent(app.store, props.item.id, next, app.now());
    },
    onError: () => showToast({ message: SAVE_FAILED }),
  });

  const edits = () => library.edit(props.item.id);
  // Checked as the editor checks it, so the hint names the field that Save goes to.
  const check = createMemo(() => {
    const edited = edits();
    return edited ? checkContent(edited, app.settings().translationLanguages) : undefined;
  });
  /** Saving the edit would change the card, or the edit still needs a change. */
  const changed = () => {
    const result = check();
    return result !== undefined && !(result.ok && sameContent(result.card, card.value()));
  };

  /** The fields open where the card was, and the learner starts in the first one. */
  const focusFields = () => {
    flush();
    fields?.querySelector<HTMLElement>('input, textarea')?.focus();
  };
  /** The fields leave the page: focus goes back to Edit card, not to the page. */
  const close = (itemId: string) => {
    library.setEdit(itemId, null);
    flush();
    editButton?.focus();
  };

  const edit = () => {
    if (!app.online()) return;
    library.setEdit(props.item.id, card.value());
    focusFields();
  };

  /** Undo of Cancel: the edit opens again as it was, on its item's screen. */
  const reopen = (itemId: string, open: CardContent) => {
    library.setEdit(itemId, open);
    navigate(`/library/${encodeURIComponent(itemId)}`);
    focusFields();
  };
  const cancel = () => {
    const open = edits();
    if (inFlight || open === undefined) return;
    const lost = changed();
    const itemId = props.item.id;
    close(itemId);
    // Words the learner typed are never lost without a way back.
    if (lost) {
      showToast({
        message: DISCARDED,
        action: { label: 'Undo', onAction: () => reopen(itemId, open) },
      });
    }
  };

  const undoSave = (itemId: string, previous: KindContent) => {
    updateContent(app.store, itemId, previous, app.now()).catch(() =>
      showToast({ message: UNDO_SAVE_FAILED }),
    );
  };
  const save = async () => {
    const result = check();
    if (inFlight || !app.online() || result === undefined) return;
    // While the card needs a change, Save goes to the first field to fix, as Done does.
    if (!result.ok) {
      if (fields) focusFirstIssue(fields);
      return;
    }
    const itemId = props.item.id;
    // Nothing changed: nothing to save, as for an edit of the capture in the Inbox.
    if (sameContent(result.card, card.value())) {
      close(itemId);
      return;
    }
    // The fields turn off while the card is saved, which takes focus from the one in use,
    // such as the field the learner saved from with ⌘/Ctrl+Enter.
    const focused = document.activeElement;
    inFlight = true;
    const saved = await card.choose(result.card);
    inFlight = false;
    if (!saved) {
      // The fields are on again, with the learner's words: focus that went with them returns.
      flush();
      const lost = document.activeElement === null || document.activeElement === document.body;
      if (lost && focused instanceof HTMLElement && focused.isConnected) focused.focus();
      return;
    }
    const previous = replaced;
    close(itemId);
    showToast({
      message: SAVED,
      action: previous ? { label: 'Undo', onAction: () => undoSave(itemId, previous) } : undefined,
    });
  };

  // ⌘/Ctrl+Enter saves and Escape cancels, also from a field (screens.md §1, §10).
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing || event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      cancel();
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.repeat) {
      event.preventDefault();
      void save();
    }
  };

  /** Why Save waits, or what it goes to: the connection, then the first field to fix. */
  const hint = () => (app.online() ? fixCardHint(check()) : SAVE_OFFLINE);

  return (
    <div class={styles.top}>
      <div class={styles.head}>
        <p class={styles.kind}>{KIND_LABELS[props.content.kind]}</p>
        <Show when={edits() === undefined}>
          <Button
            ref={(node: HTMLButtonElement) => {
              editButton = node;
            }}
            variant="ghost"
            size="small"
            icon="pencil"
            disabled={!app.online()}
            aria-describedby={app.online() ? undefined : props.offlineHintId}
            onClick={edit}
          >
            Edit card
          </Button>
        </Show>
      </div>
      <Show
        when={edits()}
        fallback={
          <Surface class={styles.card}>
            <CardView {...card.value()} headingLevel={2} />
          </Surface>
        }
      >
        {(open) => (
          // biome-ignore lint/a11y/noStaticElementInteractions: it takes no focus itself; key presses in its fields and buttons bubble here, as in the Inbox's capture form.
          <div class={styles.editing} onKeyDown={onKeyDown}>
            <Surface class={styles.card}>
              <div
                ref={(node) => {
                  fields = node;
                }}
              >
                {/* No heading above the fields but the screen's: its sections are level 2. */}
                <CardEditor
                  card={open()}
                  onChange={(next) => library.setEdit(props.item.id, next)}
                  headingLevel={2}
                  disabled={card.saving()}
                />
              </div>
            </Surface>
            <BottomBar class={styles.bar}>
              <div class={styles.barActions}>
                <Button variant="secondary" disabled={card.saving()} onClick={cancel}>
                  Cancel
                </Button>
                <Button
                  class={styles.save}
                  icon="check"
                  busy={card.saving()}
                  disabled={!app.online() && !card.saving()}
                  aria-describedby={hint() ? hintId : undefined}
                  onClick={() => void save()}
                >
                  Save
                </Button>
              </div>
              <Show when={hint()}>
                {(text) => (
                  <p id={hintId} class={styles.hint}>
                    {text()}
                  </p>
                )}
              </Show>
            </BottomBar>
          </div>
        )}
      </Show>
    </div>
  );
}
