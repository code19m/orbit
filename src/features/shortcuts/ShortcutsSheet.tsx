import { For, Show } from 'solid-js';
import { useApp } from '~/features/context';
import { commandKey } from '~/platform';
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

/** A key pressed with the command key, as this device's keyboard names it. */
const withCommand = (label: string): Key =>
  commandKey() === '⌘' ? key(`⌘${label}`, `Command ${label}`) : key(`Ctrl+${label}`);

interface Group {
  where: string;
  shortcuts: readonly Shortcut[];
}

const VOICE: Group = {
  where: 'Voice input',
  shortcuts: [
    { action: 'Stop listening', ways: [[key('Enter')]] },
    { action: 'Take back what was said', ways: [[key('Escape')]] },
  ],
};

/** The table in screens.md §10, by where each shortcut works. `voice`: this browser has it. */
const groups = (voice: boolean): readonly Group[] => [
  {
    where: 'Anywhere',
    shortcuts: [
      { action: 'Capture', ways: [[withCommand('K')], [key('C')]] },
      { action: 'Go to Today', ways: [[key('G'), key('T')]] },
      { action: 'Go to Inbox', ways: [[key('G'), key('I')]] },
      { action: 'Go to Library', ways: [[key('G'), key('L')]] },
      { action: 'Go to Settings', ways: [[key('G'), key('S')]] },
      { action: 'Show these shortcuts', ways: [[key('?', 'Question mark')]] },
    ],
  },
  {
    where: 'Today',
    shortcuts: [{ action: 'Start practice', ways: [[key('Enter')], [key('S')]] }],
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
      { action: 'Approve', ways: [[withCommand('Enter')]] },
      { action: 'Save the capture', ways: [[withCommand('Enter')]] },
      { action: 'Cancel the edit', ways: [[key('Escape')]] },
      { action: 'Ask the AI', ways: [[withCommand('Enter')]] },
    ],
  },
  {
    where: 'Library',
    shortcuts: [
      { action: 'Search', ways: [[key('/', 'Slash')]] },
      { action: 'Clear the search', ways: [[key('Escape')]] },
      { action: 'Save the card', ways: [[withCommand('Enter')]] },
      { action: 'Cancel the edit', ways: [[key('Escape')]] },
    ],
  },
  ...(voice ? [VOICE] : []),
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
  const { voice } = useApp();
  return (
    <Sheet
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="Keyboard shortcuts"
      size="wide"
      textOnly
    >
      <div class={styles.groups}>
        <For each={groups(voice.supported)}>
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
