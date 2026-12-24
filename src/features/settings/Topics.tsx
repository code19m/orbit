import {
  createEffect,
  createMemo,
  createSignal,
  For,
  flush,
  Loading,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import type { Topic } from '~/data/schemas';
import { addTopic, deleteTopic, UnfinishedDeleteError } from '~/data/topics';
import { LIMITS } from '~/domain/model';
import { ENGLISH, tidyTopicName, topicNamed } from '~/domain/topics';
import { needsConnection, SAVE_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { VoiceTextField } from '~/features/voice';
import { Button, IconButton, Skeleton, showToast } from '~/ui';
import { Section } from './Section';
import type { Saver } from './saver';
import { alreadyATopic, DeleteTopicSheet, RenameTopicSheet } from './TopicSheets';
import styles from './Topics.module.css';

const DELETED = 'Topic deleted.';
const DELETE_FAILED = 'Could not delete the topic. Try again.';
/** Some items lost the topic, but it stays, and deleting it again finishes (data/topics.ts). */
const DELETE_UNFINISHED = 'The topic is not fully deleted. Delete it again to finish.';
const LIST_FULL = `You can have up to ${LIMITS.topics} topics. Delete one to add another.`;

interface RowButtons {
  remove?: HTMLButtonElement;
}

/** How many of a topic's items have lost it, while its delete runs. */
interface Progress {
  done: number;
  total: number;
}

/**
 * Topics (screens.md §9): the learner's list, the only topics a card can have and the AI can
 * choose from. English is always on it; the others can be added, renamed and deleted.
 */
export function Topics(props: { saver: Saver }) {
  return (
    <Section
      title="Topics"
      hint="Questions get their topics from this list: the AI suggests some, and you choose. Words and grammar are always in English."
      saved={props.saver.saved() === 'topics'}
      offline={needsConnection('Saving')}
    >
      <Loading fallback={<TopicsSkeleton />}>
        <TopicList saver={props.saver} />
        <AddTopic saver={props.saver} />
      </Loading>
    </Section>
  );
}

function TopicsSkeleton() {
  return (
    <div class={styles.skeleton} aria-busy="true">
      <span class="visually-hidden" role="status">
        Loading
      </span>
      <Skeleton width="45%" />
      <Skeleton width="30%" />
      <Skeleton width="55%" />
    </div>
  );
}

function TopicList(props: { saver: Saver }) {
  const app = useApp();
  const rows = new Map<string, RowButtons>();
  let list: HTMLUListElement | undefined;

  // The topic of each sheet stays set after it closes, for its exit animation.
  const [renaming, setRenaming] = createSignal<Topic>();
  const [renameOpen, setRenameOpen] = createSignal(false);
  const [deleting, setDeleting] = createSignal<Topic>();
  const [deleteOpen, setDeleteOpen] = createSignal(false);
  // The topics being deleted, each with how many of its items have lost it.
  const [progress, setProgress] = createSignal<ReadonlyMap<string, Progress>>(new Map());
  const report = (topicId: string, value: Progress | undefined) => {
    const next = new Map(progress());
    if (value) next.set(topicId, value);
    else next.delete(topicId);
    setProgress(next);
  };
  // Read by the handler: the signal shows a new value only after the next flush.
  const inFlight = new Set<string>();

  // A sheet closes when its topic is gone: deleted here or on another device. Memos, so a
  // sheet hears only real changes: a closed sheet told "closed" again would stay mounted.
  const present = (topic: Topic | undefined) =>
    topic !== undefined && app.topics().some((each) => each.id === topic.id);
  const renameShown = createMemo(() => renameOpen() && present(renaming()));
  const deleteShown = createMemo(() => deleteOpen() && present(deleting()));

  const openRename = (topic: Topic) => {
    setRenaming(topic);
    setRenameOpen(true);
  };
  const openDelete = (topic: Topic) => {
    setDeleting(topic);
    setDeleteOpen(true);
  };

  /** Focus is nowhere a learner can use: on the page itself, or in a closing sheet. */
  const focusLost = () => {
    const active = document.activeElement;
    return active === null || active === document.body || !!active.closest('[role="dialog"]');
  };

  /**
   * After a delete, focus goes to the topic that took its place, else the one before it, else
   * the list. It moves only when the delete left it nowhere.
   */
  const focusAfterDelete = (next: string | undefined) => {
    if (!focusLost()) return;
    const button = next === undefined ? undefined : rows.get(next)?.remove;
    (button?.isConnected ? button : list)?.focus();
  };

  // A sheet whose topic was deleted on another device closes, and the row it would give focus
  // back to is gone with the topic: focus goes to the list. A delete made here moves focus
  // itself (focusAfterDelete).
  createEffect(
    () => {
      const renamed = renaming();
      const deleted = deleting();
      return (
        (renameOpen() && renamed !== undefined && !present(renamed)) ||
        (deleteOpen() && deleted !== undefined && !present(deleted) && !inFlight.has(deleted.id))
      );
    },
    (gone) => {
      if (!gone) return;
      // After the sheet has tried to give focus back.
      queueMicrotask(() => {
        if (focusLost()) list?.focus();
      });
    },
  );

  const remove = async (topic: Topic | undefined) => {
    if (topic === undefined || inFlight.has(topic.id) || !app.online()) return;
    inFlight.add(topic.id);
    const list = app.topics();
    const at = list.findIndex((each) => each.id === topic.id);
    const next = at < 0 ? undefined : (list[at + 1] ?? list[at - 1])?.id;
    report(topic.id, { done: 0, total: 0 });
    try {
      await deleteTopic(app.store, topic.id, (done, total) => report(topic.id, { done, total }));
      showToast({ message: DELETED });
      // The sheet may show another topic by now; that one stays.
      if (deleting()?.id === topic.id) {
        setDeleteOpen(false);
        flush();
        // After the sheet has tried to give focus back to the row, which is gone.
        queueMicrotask(() => focusAfterDelete(next));
      }
    } catch (error) {
      showToast({
        message: error instanceof UnfinishedDeleteError ? DELETE_UNFINISHED : DELETE_FAILED,
      });
    } finally {
      inFlight.delete(topic.id);
      report(topic.id, undefined);
    }
  };

  return (
    <>
      <ul
        class={styles.list}
        aria-label="Your topics"
        tabindex="-1"
        ref={(node) => {
          list = node;
        }}
      >
        {/* Keyed: a rename brings a new object, and a rebuilt row would drop focus. */}
        <For each={app.topics()} keyed={(topic) => topic.id}>
          {(topic) => {
            // A row's id never changes: it is the row's key.
            const id = untrack(() => topic().id);
            const buttons: RowButtons = {};
            rows.set(id, buttons);
            onCleanup(() => rows.delete(id));
            return (
              <li class={styles.row}>
                <span class={styles.name}>{topic().name}</span>
                {/* English stays as it is: what it holds, in place of what can be done with it. */}
                <Show
                  when={id !== ENGLISH.id}
                  fallback={<span class={styles.holds}>Words and grammar</span>}
                >
                  <IconButton
                    icon="pencil"
                    label={`Rename ${topic().name}`}
                    disabled={!app.online() || progress().has(id)}
                    onClick={() => openRename(topic())}
                  />
                  <IconButton
                    icon="trash"
                    label={`Delete ${topic().name}`}
                    disabled={!app.online() && !progress().has(id)}
                    ref={(node) => {
                      buttons.remove = node;
                    }}
                    onClick={() => openDelete(topic())}
                  />
                </Show>
              </li>
            );
          }}
        </For>
      </ul>
      <RenameTopicSheet
        open={renameShown()}
        onOpenChange={setRenameOpen}
        topic={renaming()}
        onRenamed={(topicId) => {
          // The sheet may show another topic by now; that one stays open.
          if (renaming()?.id === topicId) setRenameOpen(false);
          props.saver.savedHere('topics');
        }}
      />
      <DeleteTopicSheet
        open={deleteShown()}
        onOpenChange={setDeleteOpen}
        topic={deleting()}
        progress={progress().get(deleting()?.id ?? '') ?? null}
        onDelete={() => void remove(deleting())}
      />
    </>
  );
}

/** Adds a topic to the list. Focus stays in the field, for the next one. */
function AddTopic(props: { saver: Saver }) {
  const app = useApp();
  const [name, setName] = createSignal('');
  // The learner tried to add this name and it was refused. Why is worked out from the list as
  // it is now, so the message goes when its reason does, such as a topic they delete for it.
  const [refused, setRefused] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  // Read by the handler: the signal shows a new value only after the next flush.
  let inFlight = false;
  let field: HTMLInputElement | HTMLTextAreaElement | undefined;
  const blank = () => tidyTopicName(name()) === '';

  const refusal = (typed: string): string | undefined => {
    const same = topicNamed(app.topics(), typed);
    if (same) return alreadyATopic(same.name);
    return app.topics().length >= LIMITS.topics ? LIST_FULL : undefined;
  };

  const add = async (event: SubmitEvent) => {
    event.preventDefault();
    if (inFlight || blank() || !app.online()) return;
    const typed = name();
    const problem = refusal(typed);
    setRefused(problem !== undefined);
    // Add turns disabled once the field is empty, which drops its focus.
    field?.focus();
    if (problem !== undefined) return;
    inFlight = true;
    setSaving(true);
    try {
      await addTopic(app.store, typed, app.now());
      // Words typed while it was saved stay for the next topic.
      if (name() === typed) setName('');
      props.saver.savedHere('topics');
    } catch {
      showToast({ message: SAVE_FAILED });
    } finally {
      inFlight = false;
      setSaving(false);
    }
  };

  return (
    <form class={styles.add} onSubmit={add}>
      <VoiceTextField
        label="New topic"
        hideLabel
        placeholder="New topic"
        value={name()}
        onChange={(value) => {
          setName(value);
          setRefused(false);
        }}
        error={refused() ? refusal(name()) : undefined}
        ref={(node) => {
          field = node;
        }}
        maxLength={LIMITS.topicName}
        enterKeyHint="done"
        class={styles.field}
      />
      <Button
        type="submit"
        variant="secondary"
        size="medium"
        icon="plus"
        busy={saving()}
        disabled={(blank() || !app.online()) && !saving()}
        class={styles.addButton}
      >
        Add topic
      </Button>
    </form>
  );
}
