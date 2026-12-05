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
import { deleteTopic, UnfinishedDeleteError } from '~/data/topics';
import { needsConnection } from '~/features/common';
import { useApp } from '~/features/context';
import { IconButton, Skeleton, showToast } from '~/ui';
import { Section } from './Section';
import type { Saver } from './saver';
import { DeleteTopicSheet, RenameTopicSheet } from './TopicSheets';
import styles from './Topics.module.css';

const DELETED = 'Topic deleted.';
const DELETE_FAILED = 'Could not delete the topic. Try again.';
/** Some items lost the topic, but it stays, and deleting it again finishes (data/topics.ts). */
const DELETE_UNFINISHED = 'The topic is not fully deleted. Delete it again to finish.';

interface RowButtons {
  remove?: HTMLButtonElement;
}

/** How many of a topic's items have lost it, while its delete runs. */
interface Progress {
  done: number;
  total: number;
}

/**
 * Topics (screens.md §9): the learner's topics, each with Rename and Delete, so a typo made
 * when approving does not stay in every filter.
 */
export function Topics(props: { saver: Saver }) {
  return (
    <Section
      title="Topics"
      saved={props.saver.saved() === 'topics'}
      offline={needsConnection('Saving')}
    >
      <Loading fallback={<TopicsSkeleton />}>
        <TopicList saver={props.saver} />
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
  let empty: HTMLParagraphElement | undefined;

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
   * the empty list's line. It moves only when the delete left it nowhere.
   */
  const focusAfterDelete = (next: string | undefined) => {
    if (!focusLost()) return;
    const button = next === undefined ? undefined : rows.get(next)?.remove;
    (button?.isConnected ? button : empty)?.focus();
  };

  // A sheet whose topic was deleted on another device closes, and the row it would give focus
  // back to is gone with the topic: focus goes to the list, or to the line that says there are
  // none. A delete made here moves focus itself (focusAfterDelete).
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
        if (focusLost()) (list?.isConnected ? list : empty)?.focus();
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
      <Show
        when={app.topics().length > 0}
        fallback={
          <p
            class={styles.empty}
            tabindex="-1"
            ref={(node) => {
              empty = node;
            }}
          >
            No topics yet. You can give a card topics when you approve it.
          </p>
        }
      >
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
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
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
