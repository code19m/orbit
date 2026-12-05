import { For, Show } from 'solid-js';
import { Sheet } from '~/ui';
import styles from './ShortcutsSheet.module.css';

/** A key as shown, and as a screen reader says it when the symbol would not read well. */
interface Key {
  label: string;
  spoken?: string;
}

interface Shortcut {
  action: string;
  /** Ways to press it; each way is one key, or keys pressed one after another. */
  ways: readonly (readonly Key[])[];
}

const key = (label: string, spoken?: string): Key => (spoken ? { label, spoken } : { label });

/** The table in screens.md §10, by where each shortcut works. */
const GROUPS: readonly { where: string; shortcuts: readonly Shortcut[] }[] = [
  {
    where: 'Anywhere',
    shortcuts: [
      {
        action: 'Capture',
        ways: [[key('⌘K', 'Command K')], [key('Ctrl+K')], [key('C')]],
      },
      { action: 'Go to Today', ways: [[key('G'), key('T')]] },
      { action: 'Go to Inbox', ways: [[key('G'), key('I')]] },
      { action: 'Go to Library', ways: [[key('G'), key('L')]] },
      { action: 'Go to Settings', ways: [[key('G'), key('S')]] },
      { action: 'Show these shortcuts', ways: [[key('?', 'Question mark')]] },
    ],
  },
  {
    where: 'Today',
    shortcuts: [{ action: 'Start the session', ways: [[key('Enter')], [key('S')]] }],
  },
  {
    where: 'Practice',
    shortcuts: [
      { action: 'Show answer', ways: [[key('Space')]] },
      { action: 'Forgot', ways: [[key('1')]] },
      { action: 'Remembered', ways: [[key('2')]] },
      { action: 'Check, Continue', ways: [[key('Enter')]] },
      { action: 'Stop', ways: [[key('Escape')]] },
    ],
  },
  {
    where: 'Inbox item',
    shortcuts: [
      {
        action: 'Approve',
        ways: [[key('⌘Enter', 'Command Enter')], [key('Ctrl+Enter')]],
      },
      {
        action: 'Save the capture you are editing',
        ways: [[key('⌘Enter', 'Command Enter')], [key('Ctrl+Enter')]],
      },
      { action: 'Cancel editing the capture', ways: [[key('Escape')]] },
      {
        action: 'Ask, in the Ask the AI field',
        ways: [[key('⌘Enter', 'Command Enter')], [key('Ctrl+Enter')]],
      },
    ],
  },
  {
    where: 'Library',
    shortcuts: [
      { action: 'Search', ways: [[key('/', 'Slash')]] },
      { action: 'Clear the search, in its field', ways: [[key('Escape')]] },
      {
        action: 'Save the card you are editing',
        ways: [[key('⌘Enter', 'Command Enter')], [key('Ctrl+Enter')]],
      },
      { action: 'Cancel editing the card', ways: [[key('Escape')]] },
    ],
  },
];

function Keys(props: { keys: readonly Key[] }) {
  return (
    <For each={props.keys}>
      {(each, index) => (
        <>
          <Show when={index() > 0}>
            <span class={styles.joiner}> then </span>
          </Show>
          <kbd class={styles.key}>
            <Show when={each.spoken} fallback={each.label}>
              {(spoken) => (
                <>
                  <span aria-hidden="true">{each.label}</span>
                  <span class="visually-hidden">{spoken()}</span>
                </>
              )}
            </Show>
          </kbd>
        </>
      )}
    </For>
  );
}

/** The list of keyboard shortcuts, opened with ? (screens.md §10). */
export function ShortcutsSheet(props: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange} title="Keyboard shortcuts" textOnly>
      <div class={styles.groups}>
        <For each={GROUPS}>
          {(group) => (
            <section class={styles.group}>
              <h3 class={styles.where}>{group.where}</h3>
              <dl class={styles.list}>
                <For each={group.shortcuts}>
                  {(shortcut) => (
                    <div class={styles.row}>
                      <dt class={styles.action}>{shortcut.action}</dt>
                      <dd class={styles.ways}>
                        <For each={shortcut.ways}>
                          {(way, index) => (
                            <>
                              <Show when={index() > 0}>
                                <span class={styles.joiner}> or </span>
                              </Show>
                              <Keys keys={way} />
                            </>
                          )}
                        </For>
                      </dd>
                    </div>
                  )}
                </For>
              </dl>
            </section>
          )}
        </For>
      </div>
    </Sheet>
  );
}
