import { createEffect, createMemo, createSignal, createUniqueId, Show, untrack } from 'solid-js';
import type { Topic } from '~/data/schemas';
import { countTopicItems, renameTopic, TopicDeletedError } from '~/data/topics';
import { LIMITS } from '~/domain/model';
import { tidyTopicName, topicNamed } from '~/domain/topics';
import { needsConnection, SAVE_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { VoiceTextField } from '~/features/voice';
import { Button, Sheet, Skeleton, showToast } from '~/ui';
import styles from './Sheets.module.css';

/** Why a name is refused: another topic has it. */
export const alreadyATopic = (name: string) => `You already have the topic ${name}.`;

const items = (count: number) => `${count} ${count === 1 ? 'item' : 'items'}`;

/** What deleting does to the topic's items, once they are counted (screens.md §9). */
function deleteNote(count: number | null): string {
  if (count === null) return 'Its items lose this topic. Their cards stay.';
  if (count === 0) return 'No items have this topic.';
  if (count === 1) return '1 item loses this topic. Its cards stay.';
  return `${count} items lose this topic. Their cards stay.`;
}

export interface RenameTopicSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The topic to rename. It stays set after the sheet closes, for the exit animation. */
  topic: Topic | undefined;
  /** The new name of this topic is stored. */
  onRenamed: (topicId: string) => void;
}

/**
 * Renames a topic (screens.md §9). A name is tidied as a new topic's name is, and a name that
 * another topic has, ignoring case, spaces and the kind of apostrophe, is refused: two topics
 * with one name would read as one in every filter. Merging them is left out on purpose.
 */
export function RenameTopicSheet(props: RenameTopicSheetProps) {
  const app = useApp();
  const hintId = createUniqueId();
  // Each opening starts from the topic's stored name, with no name refused. Writable memos:
  // typing and Save write them, and an opening sets them again in the same update. Closing
  // keeps them, for the exit animation.
  const [name, setName] = createSignal<string>(
    (typed) => (props.open ? untrack(() => props.topic?.name ?? '') : (typed ?? '')),
    { ownedWrite: true },
  );
  // Why the chosen name is refused.
  const [taken, setTaken] = createSignal<string | undefined>(
    (refused) => (props.open ? undefined : refused),
    { ownedWrite: true },
  );
  const [saving, setSaving] = createSignal(false);
  // Read by the handler: the signal shows a new value only after the next flush.
  let inFlight = false;
  let field: HTMLInputElement | HTMLTextAreaElement | undefined;

  const blank = () => tidyTopicName(name()) === '';

  const save = async (event?: Event) => {
    event?.preventDefault();
    const topic = props.topic;
    if (inFlight || topic === undefined || !app.online()) return;
    const clean = tidyTopicName(name());
    if (clean === '') return;
    if (clean === topic.name) {
      props.onOpenChange(false);
      return;
    }
    const others = app.topics().filter((each) => each.id !== topic.id);
    const other = topicNamed(others, clean);
    if (other) {
      setTaken(alreadyATopic(other.name));
      field?.focus();
      return;
    }
    inFlight = true;
    setSaving(true);
    try {
      await renameTopic(app.store, topic.id, clean);
      props.onRenamed(topic.id);
    } catch (error) {
      // Deleted on another device: the sheet closes as soon as the list hears of it.
      if (!(error instanceof TopicDeletedError)) showToast({ message: SAVE_FAILED });
    } finally {
      inFlight = false;
      setSaving(false);
    }
  };

  return (
    <Sheet
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="Rename topic"
      // Start in the field, not on the Close button.
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        field?.focus();
      }}
      footer={
        <div class={styles.footer}>
          <Button
            block
            busy={saving()}
            disabled={(!app.online() || blank()) && !saving()}
            aria-describedby={app.online() ? undefined : hintId}
            onClick={save}
          >
            Save
          </Button>
          <Show when={!app.online()}>
            <p id={hintId} class={styles.hint}>
              {needsConnection('Saving')}
            </p>
          </Show>
        </div>
      }
    >
      <form onSubmit={save}>
        <VoiceTextField
          label="Name"
          writes="name"
          value={name()}
          onChange={(value) => {
            setName(value);
            setTaken(undefined);
          }}
          error={taken()}
          ref={(node) => {
            field = node;
          }}
          maxLength={LIMITS.topicName}
          enterKeyHint="done"
        />
      </form>
    </Sheet>
  );
}

export interface DeleteTopicSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The topic to delete. It stays set after the sheet closes, for the exit animation. */
  topic: Topic | undefined;
  /** How many of its items have lost the topic, while the delete runs. */
  progress: { done: number; total: number } | null;
  onDelete: () => void;
}

/**
 * Asks before a topic is deleted, and says how many items lose it (screens.md §9). The items
 * are counted when the sheet opens and again after a failed delete, which may have changed
 * some of them. While the delete runs, the sheet shows how far it is; closing the sheet does
 * not stop it.
 */
export function DeleteTopicSheet(props: DeleteTopicSheetProps) {
  const app = useApp();
  const hintId = createUniqueId();
  const busy = () => props.progress !== null;
  /** The topic whose items to count: while the sheet is open and no delete runs. */
  const counted = createMemo(() => (props.open && !busy() ? props.topic?.id : undefined));
  // Undefined while counting; null when the count failed. A writable memo: a new count starts
  // in the same update as the opening that asks for it, so the sheet never shows the count of
  // the topic before. The count arrives later. Closing keeps it, for the exit animation.
  const [count, setCount] = createSignal<number | null | undefined>(
    (shown) => (counted() === undefined ? shown : undefined),
    { ownedWrite: true },
  );
  let cancel: HTMLButtonElement | undefined;

  createEffect(counted, (topicId) => {
    if (topicId === undefined) return;
    let current = true;
    countTopicItems(app.store, topicId).then(
      (value) => {
        if (current) setCount(value);
      },
      () => {
        if (current) setCount(null);
      },
    );
    return () => {
      current = false;
    };
  });

  return (
    <Sheet
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={`Delete the topic ${props.topic?.name ?? ''}?`}
      // Start on Cancel, the choice that changes nothing. While the delete runs there is no
      // Cancel, and the sheet starts on Close.
      onOpenAutoFocus={(event) => {
        if (!cancel?.isConnected) return;
        event.preventDefault();
        cancel.focus();
      }}
      footer={
        <div class={styles.footer}>
          <div class={styles.actions}>
            <Show when={!busy()}>
              <Button
                variant="secondary"
                size="medium"
                ref={(node: HTMLButtonElement) => {
                  cancel = node;
                }}
                onClick={() => props.onOpenChange(false)}
                class={styles.action}
              >
                Cancel
              </Button>
            </Show>
            <Button
              variant="danger"
              size="medium"
              icon="trash"
              busy={busy()}
              disabled={!app.online() && !busy()}
              aria-describedby={app.online() ? undefined : hintId}
              onClick={() => props.onDelete()}
              class={styles.action}
            >
              Delete topic
            </Button>
          </div>
          <Show when={!app.online()}>
            <p id={hintId} class={styles.hint}>
              {needsConnection('Deleting')}
            </p>
          </Show>
        </div>
      }
    >
      <div class={styles.body}>
        {/* Polite: the count arrives a moment after the sheet opens. */}
        <p class={styles.note} aria-live="polite">
          <Show
            when={count() !== undefined || busy()}
            fallback={
              <>
                <Skeleton width="80%" />
                <span class="visually-hidden">Counting the items</span>
              </>
            }
          >
            {deleteNote(count() ?? null)}
          </Show>
        </p>
        <Show when={props.progress?.total ? props.progress : undefined}>
          {(progress) => (
            <p class={styles.progress} role="status">
              Removed from {progress().done} of {items(progress().total)}.
            </p>
          )}
        </Show>
      </div>
    </Sheet>
  );
}
