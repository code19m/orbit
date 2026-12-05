import type { JSX } from '@solidjs/web';
import { createUniqueId, Show } from 'solid-js';
import { useApp } from '~/features/context';
import { Icon, Surface } from '~/ui';
import styles from './Section.module.css';

export interface SectionProps {
  title: string;
  /** Shows the quiet "Saved" status: the last change here is stored. */
  saved?: boolean | undefined;
  /**
   * Why the section's actions wait while offline. The page says it once on screen (Settings);
   * each section repeats it for screen readers only, so a learner who jumps to a section by
   * its heading hears why its controls are disabled.
   */
  offline?: string | undefined;
  children: JSX.Element;
}

/** One group of settings: a title, its "Saved" status, and its controls on a card. */
export function Section(props: SectionProps) {
  const app = useApp();
  const id = createUniqueId();
  return (
    <section class={styles.section} aria-labelledby={id}>
      <div class={styles.head}>
        <h2 id={id} class={styles.title}>
          {props.title}
        </h2>
        {/* Always in the page, so screen readers announce "Saved" when it appears. */}
        <p class={styles.status} role="status">
          <Show when={props.saved}>
            <span class={styles.saved}>
              <Icon name="check" size="small" />
              Saved
            </span>
          </Show>
        </p>
      </div>
      <Show when={props.offline !== undefined && !app.online()}>
        <p class="visually-hidden">{props.offline}</p>
      </Show>
      <Surface class={styles.body}>{props.children}</Surface>
    </section>
  );
}
