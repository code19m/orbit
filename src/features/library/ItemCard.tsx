import { useNavigate } from '@solidjs/router';
import { createMemo, createUniqueId, flush, onSettled, Show } from 'solid-js';
import { updateContent } from '~/data/items';
import type { Item, KindContent } from '~/data/schemas';
import { checkContent, sameContent } from '~/domain/edit';
import { CardEditor, CardView, fixCardHint, focusFirstIssue, KIND_LABELS } from '~/features/card';
import { needsConnection, SAVE_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { type OpenEdit, useLibrary } from '~/features/library-session';
import { BottomBar, Button, Surface, showToast } from '~/ui';
import { createChoice } from './choice';
import styles from './LibraryItem.module.css';

/** Messages from screens.md §11. */
const SAVED = 'Card saved.';
const SAVED_OVER = 'Card saved. It replaced changes from another device.';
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
 * shows it at once; Undo puts back the card the save replaced. Save and Cancel compare the
 * fields to the card they opened from, so an edit left as it was never writes back a card that
 * another device changed meanwhile.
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
    return edited ? checkContent(edited.card, app.settings().translationLanguages) : undefined;
  });
  /** A save of the edit runs, maybe started before the learner left this screen and came back. */
  const saving = () => card.saving() || edits()?.saving === true;
  /** The fields differ from the card they opened from, or still need a change. */
  const changed = () => {
    const result = check();
    const from = edits()?.from;
    return result !== undefined && !(result.ok && from && sameContent(result.card, from));
  };

  /** The learner starts in the first field. */
  const focusFirstField = () => fields?.querySelector<HTMLElement>('input, textarea')?.focus();
  /** The fields open where the card was, with focus in them. */
  const focusFields = () => {
    flush();
    focusFirstField();
  };
  /** The fields leave the page: focus goes back to Edit card, not to the page. */
  const close = (itemId: string) => {
    library.setEdit(itemId, null);
    flush();
    editButton?.focus();
  };

  const edit = () => {
    if (!app.online()) return;
    const from = card.value();
    library.setEdit(props.item.id, { card: from, from, saving: false });
    focusFields();
  };

  /**
   * Undo of Cancel: the edit opens again as it was, on its item's screen, which may have to
   * load first, so that screen moves focus into the fields when it shows them.
   */
  const reopen = (itemId: string, open: OpenEdit) => {
    library.setEdit(itemId, { ...open, saving: false });
    library.focusEdit(itemId);
    navigate(`/library/${encodeURIComponent(itemId)}`);
  };
  const cancel = () => {
    const open = edits();
    if (inFlight || open === undefined || open.saving) return;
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
    const open = edits();
    if (inFlight || !app.online() || result === undefined || open === undefined) return;
    if (open.saving) return;
    // While the card needs a change, Save goes to the first field to fix, as Done does.
    if (!result.ok) {
      if (fields) focusFirstIssue(fields);
      return;
    }
    const itemId = props.item.id;
    // Nothing changed since the fields opened, or the card already says it: nothing to save,
    // as for an edit of the capture in the Inbox. A change from another device stays.
    if (sameContent(result.card, open.from) || sameContent(result.card, card.value())) {
      close(itemId);
      return;
    }
    // The fields turn off while the card is saved, which takes focus from the one in use,
    // such as the field the learner saved from with ⌘/Ctrl+Enter.
    const focused = document.activeElement;
    inFlight = true;
    library.setEdit(itemId, { ...open, saving: true });
    const saved = await card.choose(result.card);
    inFlight = false;
    if (!saved) {
      const still = library.edit(itemId);
      if (still) library.setEdit(itemId, { ...still, saving: false });
      // The fields are on again, with the learner's words: focus that went with them returns.
      flush();
      const lost = document.activeElement === null || document.activeElement === document.body;
      if (lost && focused instanceof HTMLElement && focused.isConnected) focused.focus();
      return;
    }
    const previous = replaced;
    close(itemId);
    // Another device changed the card after the fields opened: the save replaced that change
    // (last write wins), so say so; Undo brings it back.
    const over = previous !== null && !sameContent(previous, open.from);
    showToast({
      message: over ? SAVED_OVER : SAVED,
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
        {(open) => {
          // Undo of Cancel from another screen asked for focus in the fields once they show.
          onSettled(() => {
            if (library.takeEditFocus(props.item.id)) focusFirstField();
          });
          return (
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
                    card={open().card}
                    onChange={(next) => {
                      const edit = edits();
                      if (edit) library.setEdit(props.item.id, { ...edit, card: next });
                    }}
                    headingLevel={2}
                    disabled={saving()}
                  />
                </div>
              </Surface>
              <BottomBar class={styles.bar}>
                <div class={styles.barActions}>
                  <Button variant="secondary" disabled={saving()} onClick={cancel}>
                    Cancel
                  </Button>
                  <Button
                    class={styles.save}
                    icon="check"
                    busy={saving()}
                    disabled={!app.online() && !saving()}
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
          );
        }}
      </Show>
    </div>
  );
}
