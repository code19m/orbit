import { For } from 'solid-js';
import { EmptyState } from '~/ui';
import styles from './SetupNeeded.module.css';

/**
 * This copy of Orbit has no Firebase configuration. Only whoever deploys it sees this; it
 * names the missing values and where they go (`.env.example`).
 */
export default function SetupNeeded(props: { missing: readonly string[] }) {
  return (
    <main class={styles.page}>
      <h1 class="visually-hidden">Orbit setup</h1>
      <EmptyState icon="settings" title="Orbit is not set up yet.">
        Add these values to .env.local, as .env.example explains, then build again.
      </EmptyState>
      <ul class={styles.list}>
        <For each={props.missing}>
          {(key) => (
            <li>
              <code>{key}</code>
            </li>
          )}
        </For>
      </ul>
    </main>
  );
}
