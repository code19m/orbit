import { createUniqueId, For, Show } from 'solid-js';
import type { Topic } from '~/data/schemas';
import { type ItemKind, type Level, LIMITS } from '~/domain/model';
import { LEVEL_OPTIONS, levelHint } from '~/features/card';
import { commandKey } from '~/platform';
import {
  BottomBar,
  Button,
  Chip,
  ChipRow,
  Hint,
  Menu,
  type MenuItem,
  SegmentedControl,
} from '~/ui';
import styles from './Decide.module.css';

export interface DecideChoicesProps {
  kind: ItemKind;
  level: Level;
  onLevel: (level: Level) => void;
  /** The topics on the learner's list, for a question. */
  topics: readonly Topic[];
  /** Ids of the chosen ones. */
  selected: ReadonlySet<string>;
  onToggleTopic: (topicId: string) => void;
}

/**
 * Level and, for a question, topics, before Approve (screens.md §6, Decide). Words and grammar
 * are always English, so there is nothing to choose.
 */
export function DecideChoices(props: DecideChoicesProps) {
  const headingId = createUniqueId();
  const full = () => props.selected.size >= LIMITS.topicsPerItem;
  return (
    <section class={styles.choices} aria-labelledby={headingId}>
      <h2 id={headingId} class="visually-hidden">
        Decide
      </h2>
      <SegmentedControl
        label="Level"
        options={LEVEL_OPTIONS}
        value={props.level}
        onChange={(level) => props.onLevel(level)}
        hint={<Hint about="Level" text={levelHint(props.kind)} />}
      />
      <Show when={props.kind === 'question'}>
        <div class={styles.topics}>
          <p class={styles.label} aria-hidden="true">
            Topics
          </p>
          <ChipRow label="Topics" scroll>
            {/* Keyed: every Inbox update brings new objects, and a rebuilt chip would drop focus. */}
            <For each={props.topics} keyed={(topic) => topic.id}>
              {(topic) => (
                <Chip
                  pressed={props.selected.has(topic().id)}
                  disabled={full() && !props.selected.has(topic().id)}
                  onClick={() => props.onToggleTopic(topic().id)}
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
      </Show>
    </section>
  );
}

export interface ActionBarProps {
  menu: readonly MenuItem[];
  approving: boolean;
  /** False while Approve cannot run: nothing to approve, offline, editing, or busy. */
  canApprove: boolean;
  /** Why Approve waits, when the learner cannot see it elsewhere. */
  hint: string | undefined;
  onApprove: () => void;
}

/** The sticky bar: the item's menu and Approve, always within reach. Toasts show above it. */
export function ActionBar(props: ActionBarProps) {
  const hintId = createUniqueId();
  return (
    <BottomBar class={styles.bar}>
      <div class={styles.actions}>
        <Menu label="More actions" items={props.menu} />
        <Button
          class={styles.approve}
          icon="check"
          busy={props.approving}
          disabled={!props.canApprove && !props.approving}
          aria-describedby={props.hint ? hintId : undefined}
          shortcut={`${commandKey()} ↵`}
          onClick={() => props.onApprove()}
        >
          Approve
        </Button>
      </div>
      <Show when={props.hint}>
        {(hint) => (
          <p id={hintId} class={styles.hint}>
            {hint()}
          </p>
        )}
      </Show>
    </BottomBar>
  );
}
