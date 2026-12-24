import { For, Loading, Show } from 'solid-js';
import { Waiting } from '~/features/common';
import { useApp } from '~/features/context';
import { InboxRow, WritingStatus } from '~/features/item-row';
import { EmptyState, Rows, RowsSkeleton, Surface } from '~/ui';

/** Inbox (screens.md §6, list): what was captured, oldest first, with each draft's state. */
export function Inbox() {
  const app = useApp();
  // An empty copy may be old, but without a connection it is all there is to go by.
  const known = () => !app.online() || app.synced();
  return (
    <Loading
      fallback={
        <Waiting>
          <ListSkeleton />
        </Waiting>
      }
    >
      <WritingStatus />
      <Show
        when={app.inbox().length > 0}
        fallback={
          <Show when={known()} fallback={<ListSkeleton />}>
            <EmptyState icon="inbox" title="Your Inbox is empty.">
              Capture a word or a question, and its card appears here.
            </EmptyState>
          </Show>
        }
      >
        <Surface padding="none">
          <Rows label="Inbox items">
            {/* Keyed by id: a new snapshot updates rows in place, so focus stays put. */}
            <For each={app.inbox()} keyed={(item) => item.id}>
              {(item) => <InboxRow item={item()} />}
            </For>
          </Rows>
        </Surface>
      </Show>
    </Loading>
  );
}

/** The list on its way, in its shape. */
function ListSkeleton() {
  return (
    <div aria-busy="true">
      <span class="visually-hidden" role="status">
        Loading
      </span>
      <Surface padding="none">
        <RowsSkeleton count={4} />
      </Surface>
    </div>
  );
}
