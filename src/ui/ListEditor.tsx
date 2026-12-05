import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, For, flush, Show } from 'solid-js';
import { Button } from './Button';
import { IconButton } from './IconButton';
import styles from './ListEditor.module.css';

export interface ListEditorProps<T> {
  /** The list's name for screen readers, such as "Examples". */
  label: string;
  items: readonly T[];
  onChange: (items: T[]) => void;
  /** A new, empty entry, for Add. */
  create: () => T;
  /** The name of one entry, shown above it, such as "Example 2". */
  itemLabel: (index: number) => string;
  /** The Add button's text, such as "Add an example". */
  addLabel: string;
  /** Remove hides at the fewest entries, Add at the most. */
  min?: number | undefined;
  max?: number | undefined;
  disabled?: boolean | undefined;
  /** An entry's fields. `set` replaces the entry. */
  children: (item: Accessor<T>, index: Accessor<number>, set: (item: T) => void) => JSX.Element;
  class?: string | undefined;
}

interface EntryControls {
  root?: HTMLElement;
  up?: HTMLButtonElement;
  down?: HTMLButtonElement;
  remove?: HTMLButtonElement;
}

/**
 * A list the learner edits: each entry has its own fields, and Move up, Move down and Remove;
 * Add puts a new entry at the end and moves focus into it. Each entry keeps its elements while
 * it moves, so a field being typed in or listened to stays with its text, and focus follows
 * the entry that moved.
 */
export function ListEditor<T>(props: ListEditorProps<T>) {
  // Entries have no ids of their own (they may be plain text), so the list gives each a key.
  // A change made here brings its own keys. A change from outside of the same length (typing)
  // keeps them; any other starts again.
  let counter = 0;
  const newKey = () => `entry-${counter++}`;
  let pending: { items: readonly T[]; keys: string[] } | undefined;
  const keys = createMemo<string[]>((previous) => {
    const items = props.items;
    if (pending?.items === items) {
      const ownKeys = pending.keys;
      pending = undefined;
      return ownKeys;
    }
    if (previous?.length === items.length) return previous;
    return items.map(newKey);
  });
  const controls = new Map<string, EntryControls>();
  let addButton: HTMLButtonElement | undefined;

  const count = () => props.items.length;
  const canRemove = () => count() > (props.min ?? 0);
  const canAdd = () => count() < (props.max ?? Number.POSITIVE_INFINITY);

  /** Applies a change made here, with the keys that follow the entries. */
  const change = (items: T[], nextKeys: string[]) => {
    pending = { items, keys: nextKeys };
    props.onChange(items);
    // The entries change now, so focus can follow them.
    flush();
  };

  const set = (index: number, item: T) => {
    const items = [...props.items];
    items[index] = item;
    pending = { items, keys: keys() };
    props.onChange(items);
  };

  const move = (index: number, by: -1 | 1) => {
    const to = index + by;
    if (to < 0 || to >= count()) return;
    const items = [...props.items];
    const nextKeys = [...keys()];
    const key = nextKeys[index] as string;
    items.splice(to, 0, ...items.splice(index, 1));
    nextKeys.splice(to, 0, ...nextKeys.splice(index, 1));
    change(items, nextKeys);
    // Focus stays on the entry that moved: on the same button, or on the other one when the
    // entry reached the end of the list and this button turned disabled.
    const entry = controls.get(key);
    const atEnd = by < 0 ? to === 0 : to === count() - 1;
    const same = by < 0 ? entry?.up : entry?.down;
    const other = by < 0 ? entry?.down : entry?.up;
    (atEnd ? other : same)?.focus();
  };

  const remove = (index: number) => {
    const items = props.items.filter((_, at) => at !== index);
    const nextKeys = keys().filter((_, at) => at !== index);
    controls.delete(keys()[index] as string);
    change(items, nextKeys);
    // Focus goes to the entry that took its place, else on to Add. At the fewest entries the
    // Remove buttons are gone: then it goes to that entry's first field.
    const neighbour = nextKeys[index];
    if (neighbour === undefined) {
      addButton?.focus();
      return;
    }
    const entry = controls.get(neighbour);
    const target = entry?.remove?.isConnected
      ? entry.remove
      : entry?.root?.querySelector<HTMLElement>('input, textarea');
    target?.focus();
  };

  const add = () => {
    const key = newKey();
    change([...props.items, props.create()], [...keys(), key]);
    controls.get(key)?.root?.querySelector<HTMLElement>('input, textarea')?.focus();
  };

  return (
    <div class={[styles.root, props.class]}>
      <Show when={count() > 0}>
        <ol class={styles.list} aria-label={props.label}>
          {/* Keys are unique, so each entry keeps its elements wherever it moves. */}
          <For each={keys()}>
            {(key, index) => {
              const name = () => props.itemLabel(index());
              const entry: EntryControls = {};
              controls.set(key, entry);
              return (
                <li
                  class={styles.entry}
                  ref={(node) => {
                    entry.root = node;
                  }}
                >
                  <div class={styles.head}>
                    <span class={styles.name} aria-hidden="true">
                      {name()}
                    </span>
                    <div class={styles.controls}>
                      <IconButton
                        icon="arrow-up"
                        label={`Move ${name()} up`}
                        size="compact"
                        disabled={props.disabled || index() === 0}
                        ref={(node) => {
                          entry.up = node;
                        }}
                        onClick={() => move(index(), -1)}
                      />
                      <IconButton
                        icon="arrow-down"
                        label={`Move ${name()} down`}
                        size="compact"
                        disabled={props.disabled || index() === count() - 1}
                        ref={(node) => {
                          entry.down = node;
                        }}
                        onClick={() => move(index(), 1)}
                      />
                      <Show when={canRemove()}>
                        <IconButton
                          icon="x"
                          label={`Remove ${name()}`}
                          size="compact"
                          disabled={props.disabled}
                          ref={(node) => {
                            entry.remove = node;
                          }}
                          onClick={() => remove(index())}
                        />
                      </Show>
                    </div>
                  </div>
                  {/* The group's name gives each field its entry, such as "Meaning 2". */}
                  <fieldset class={styles.fields} aria-label={name()}>
                    {props.children(
                      () => props.items[index()] as T,
                      index,
                      (item) => set(index(), item),
                    )}
                  </fieldset>
                </li>
              );
            }}
          </For>
        </ol>
      </Show>
      <Show when={canAdd()}>
        <Button
          variant="ghost"
          size="small"
          icon="plus"
          class={styles.add}
          disabled={props.disabled}
          ref={(node: HTMLButtonElement) => {
            addButton = node;
          }}
          onClick={add}
        >
          {props.addLabel}
        </Button>
      </Show>
    </div>
  );
}
