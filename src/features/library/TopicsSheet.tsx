import { createMemo, createSignal, createUniqueId, For, Show, untrack } from 'solid-js';
import { LIMITS } from '~/domain/model';
import { needsConnection } from '~/features/common';
import { useApp } from '~/features/context';
import { Button, Chip, ChipRow, Sheet } from '~/ui';
import styles from './TopicsSheet.module.css';

export interface TopicsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The question's topics when the sheet opens. */
  topicIds: readonly string[];
  saving: boolean;
  /** Saves the chosen topics; the sheet closes once they are saved. */
  onSave: (topicIds: string[]) => void;
}

/**
 * Topics of a study question in the Library (screens.md §8): the topics on the learner's list
 * as toggle chips. Nothing is saved until Save.
 */
export function TopicsSheet(props: TopicsSheetProps) {
  const app = useApp();
  const hintId = createUniqueId();
  // Each opening starts from the question's topics as stored. A writable memo: the learner's
  // choices write it, and an opening sets it again in the same update. Closing keeps it, for
  // the exit animation.
  const [picked, setPicked] = createSignal<ReadonlySet<string>>(
    // Read once: a change from another device while the sheet is open keeps the choices.
    (current) => (props.open ? new Set(untrack(() => props.topicIds)) : (current ?? new Set())),
    { ownedWrite: true },
  );
  let body: HTMLDivElement | undefined;

  // Only topics on screen count: one deleted on another device is neither shown nor saved.
  const chosen = createMemo(() =>
    app.topics().flatMap((topic) => (picked().has(topic.id) ? topic.id : [])),
  );
  const full = () => chosen().length >= LIMITS.topicsPerItem;

  const toggle = (topicId: string) => {
    const next = new Set(picked());
    if (next.has(topicId)) next.delete(topicId);
    else next.add(topicId);
    setPicked(next);
  };

  const save = () => {
    if (!props.saving && app.online()) props.onSave(chosen());
  };

  return (
    <Sheet
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="Topics"
      // Start on the first topic that can be pressed, not on Close. With 10 topics, only the
      // question's own can be pressed.
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        body?.querySelector<HTMLElement>('button[aria-pressed]:not(:disabled)')?.focus();
      }}
      footer={
        <div class={styles.footer}>
          <Button
            block
            busy={props.saving}
            disabled={!app.online() && !props.saving}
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
      <div ref={body} class={styles.body}>
        <ChipRow label="Topics">
          {/* Keyed: a topics update brings new objects, and a rebuilt chip would drop focus. */}
          <For each={app.topics()} keyed={(topic) => topic.id}>
            {(topic) => (
              <Chip
                pressed={picked().has(topic().id)}
                disabled={full() && !picked().has(topic().id)}
                onClick={() => toggle(topic().id)}
              >
                {topic().name}
              </Chip>
            )}
          </For>
        </ChipRow>
        <Show when={full()}>
          <p class={styles.hint}>An item can have up to {LIMITS.topicsPerItem} topics.</p>
        </Show>
      </div>
    </Sheet>
  );
}
