import { createSignal, createUniqueId, For, Show } from 'solid-js';
import { type ItemKind, LEVELS, type Level, LIMITS } from '~/domain/model';
import { VoiceTextField } from '~/features/voice';
import {
  Button,
  Chip,
  ChipRow,
  Menu,
  type MenuItem,
  SegmentedControl,
  type SegmentOption,
  Sheet,
} from '~/ui';
import styles from './Decide.module.css';

const LEVEL_OPTIONS: readonly SegmentOption<Level>[] = LEVELS.map((level) => ({
  value: level,
  label: level === 'recognize' ? 'Recognize' : 'Master',
}));

/** One line on what the chosen level means for this kind (learning-model.md §4). */
const LEVEL_NOTES: Readonly<Record<'vocab' | 'other', Readonly<Record<Level, string>>>> = {
  vocab: {
    recognize: 'Understand it when you meet it. You practise from the word to its meaning.',
    master: 'Use it yourself. You also practise recalling the word from its meaning.',
  },
  other: {
    recognize: 'Understand it when you meet it. Reviews come less often.',
    master: 'Explain or use it yourself. Reviews come more often.',
  },
};

/** A topic the learner can give the item: one of theirs, or a new name to create on approval. */
export interface TopicChoice {
  /** The name in lower case; it names the topic across devices and suggestions. */
  key: string;
  name: string;
}

export interface DecideChoicesProps {
  kind: ItemKind;
  level: Level;
  onLevel: (level: Level) => void;
  topics: readonly TopicChoice[];
  selected: ReadonlySet<string>;
  onToggleTopic: (topic: TopicChoice) => void;
  /** Adds a new topic name, pressed. It is created when the item is approved. */
  onNewTopic: (name: string) => void;
}

/** Level and topics, before Approve (screens.md §6, Decide). */
export function DecideChoices(props: DecideChoicesProps) {
  const headingId = createUniqueId();
  const full = () => props.selected.size >= LIMITS.topicsPerItem;
  const [adding, setAdding] = createSignal(false);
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
        description={LEVEL_NOTES[props.kind === 'vocab' ? 'vocab' : 'other'][props.level]}
      />
      <div class={styles.topics}>
        <p class={styles.label} aria-hidden="true">
          Topics
        </p>
        <ChipRow label="Topics" scroll>
          {/* Keyed: every Inbox update brings new objects, and a rebuilt chip would drop focus. */}
          <For each={props.topics} keyed={(topic) => topic.key}>
            {(topic) => (
              <Chip
                pressed={props.selected.has(topic().key)}
                disabled={full() && !props.selected.has(topic().key)}
                onClick={() => props.onToggleTopic(topic())}
              >
                {topic().name}
              </Chip>
            )}
          </For>
          <Chip icon="plus" disabled={full()} onClick={() => setAdding(true)}>
            New topic
          </Chip>
        </ChipRow>
        <Show when={full()}>
          <p class={styles.hint}>An item can have up to {LIMITS.topicsPerItem} topics.</p>
        </Show>
      </div>
      <NewTopicSheet
        open={adding()}
        onOpenChange={setAdding}
        onAdd={(name) => {
          props.onNewTopic(name);
          setAdding(false);
        }}
      />
    </section>
  );
}

function NewTopicSheet(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (name: string) => void;
}) {
  const [name, setName] = createSignal('');
  let field: HTMLInputElement | HTMLTextAreaElement | undefined;
  const blank = () => name().trim() === '';
  const add = (event?: Event) => {
    event?.preventDefault();
    if (blank()) return;
    props.onAdd(name());
    setName('');
  };
  return (
    <Sheet
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="New topic"
      // Start in the field, not on the Close button.
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        field?.focus();
      }}
      footer={
        <Button block disabled={blank()} onClick={add}>
          Add topic
        </Button>
      }
    >
      <form onSubmit={add}>
        <VoiceTextField
          label="Name"
          value={name()}
          onChange={setName}
          ref={(node) => {
            field = node;
          }}
          maxLength={LIMITS.topicName}
          enterKeyHint="done"
          description="The topic is saved when you approve the card."
        />
      </form>
    </Sheet>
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

/** The sticky bar: the item's menu and Approve, always within reach. */
export function ActionBar(props: ActionBarProps) {
  const hintId = createUniqueId();
  return (
    <div class={styles.bar}>
      <div class={styles.actions}>
        <Menu label="More actions" items={props.menu} />
        <Button
          class={styles.approve}
          icon="check"
          busy={props.approving}
          disabled={!props.canApprove && !props.approving}
          aria-describedby={props.hint ? hintId : undefined}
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
    </div>
  );
}
