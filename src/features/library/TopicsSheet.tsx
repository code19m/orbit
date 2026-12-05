import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Show,
  untrack,
} from 'solid-js';
import { LIMITS } from '~/domain/model';
import { tidyTopicName, topicKey } from '~/domain/topics';
import { needsConnection } from '~/features/common';
import { useApp } from '~/features/context';
import { VoiceTextField } from '~/features/voice';
import { Button, Chip, ChipRow, Sheet } from '~/ui';
import styles from './TopicsSheet.module.css';

/** An item's topics as the learner chose them: their own by id, and new ones by name. */
export interface TopicsChange {
  topicIds: string[];
  /** New topics, created with the change. */
  names: string[];
}

interface TopicChoice {
  /** A topic's id, or `new:` and the name in lower case for a topic not created yet. */
  key: string;
  name: string;
}

const newKey = (name: string) => `new:${topicKey(name)}`;

export interface TopicsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The item's topics as the screen shows them, new ones just saved by name included. */
  topics: TopicsChange;
  saving: boolean;
  /** Saves the change; the sheet closes once it is saved. */
  onSave: (change: TopicsChange) => void;
}

/**
 * Topics of a Library item (screens.md §8): the learner's topics as toggle chips, and a field
 * for a new one. Nothing is saved until Save; a new topic is created with the change.
 */
export function TopicsSheet(props: TopicsSheetProps) {
  const app = useApp();
  const hintId = createUniqueId();
  const [picked, setPicked] = createSignal<ReadonlySet<string>>(new Set(), { ownedWrite: true });
  const [added, setAdded] = createSignal<readonly string[]>([], { ownedWrite: true });
  const [name, setName] = createSignal('', { ownedWrite: true });
  let body: HTMLDivElement | undefined;
  let field: HTMLInputElement | HTMLTextAreaElement | undefined;

  // Each opening starts from the item's topics as the screen shows them. Right after a save,
  // that can include new topics by name that the item's listener has not reported yet.
  createEffect(
    () => props.open,
    (open) => {
      if (!open) return;
      // Read once: a change from another device while the sheet is open keeps the choices.
      const { topicIds, names } = untrack(() => props.topics);
      const known = untrack(() => app.topics());
      const ids = new Set(topicIds);
      const fresh: string[] = [];
      for (const each of names) {
        // A new topic the topics listener already reported is picked as itself.
        const same = known.find((topic) => topicKey(topic.name) === topicKey(each));
        if (same) ids.add(same.id);
        else fresh.push(each);
      }
      setPicked(new Set([...ids, ...fresh.map(newKey)]));
      setAdded(fresh);
      setName('');
    },
  );

  const choices = createMemo((): TopicChoice[] => [
    ...app.topics().map((topic) => ({ key: topic.id, name: topic.name })),
    ...added().map((each) => ({ key: newKey(each), name: each })),
  ]);
  // Only topics on screen count: one deleted on another device is neither shown nor saved.
  const chosen = createMemo(() => choices().filter((topic) => picked().has(topic.key)));
  const full = () => chosen().length >= LIMITS.topicsPerItem;
  const blank = () => tidyTopicName(name()) === '';

  const toggle = (topic: TopicChoice) => {
    const next = new Set(picked());
    if (next.has(topic.key)) next.delete(topic.key);
    else next.add(topic.key);
    setPicked(next);
  };

  const add = (event?: Event) => {
    event?.preventDefault();
    const clean = tidyTopicName(name());
    if (clean === '' || full()) return;
    // A name the learner already has picks that topic instead of making a second one.
    const same = choices().find((topic) => topicKey(topic.name) === topicKey(clean));
    if (!same) setAdded([...added(), clean]);
    setPicked(new Set([...picked(), same?.key ?? newKey(clean)]));
    setName('');
  };

  const save = () => {
    if (props.saving || !app.online()) return;
    props.onSave({
      topicIds: chosen().flatMap((topic) => (topic.key.startsWith('new:') ? [] : [topic.key])),
      names: chosen().flatMap((topic) => (topic.key.startsWith('new:') ? [topic.name] : [])),
    });
  };

  return (
    <Sheet
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="Topics"
      // Start on the first topic that can be pressed, or in the field when there is none, not
      // on Close. With 10 topics, only the item's own can be pressed.
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        (body?.querySelector<HTMLElement>('button[aria-pressed]:not(:disabled)') ?? field)?.focus();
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
        <Show
          when={choices().length > 0}
          fallback={<p class={styles.hint}>You have no topics yet. Add one below.</p>}
        >
          <ChipRow label="Topics">
            {/* Keyed: a topics update brings new objects, and a rebuilt chip would drop focus. */}
            <For each={choices()} keyed={(topic) => topic.key}>
              {(topic) => (
                <Chip
                  pressed={picked().has(topic().key)}
                  disabled={full() && !picked().has(topic().key)}
                  onClick={() => toggle(topic())}
                >
                  {topic().name}
                </Chip>
              )}
            </For>
          </ChipRow>
        </Show>
        <Show when={full()}>
          <p class={styles.hint}>An item can have up to {LIMITS.topicsPerItem} topics.</p>
        </Show>
        <form class={styles.add} onSubmit={add}>
          <VoiceTextField
            label="New topic"
            value={name()}
            onChange={setName}
            ref={(node) => {
              field = node;
            }}
            maxLength={LIMITS.topicName}
            enterKeyHint="done"
            class={styles.field}
          />
          <Button
            variant="secondary"
            size="medium"
            icon="plus"
            disabled={blank() || full()}
            onClick={add}
          >
            Add topic
          </Button>
        </form>
      </div>
    </Sheet>
  );
}
