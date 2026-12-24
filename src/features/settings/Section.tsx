import type { JSX } from '@solidjs/web';
import { createUniqueId, Show } from 'solid-js';
import { useApp } from '~/features/context';
import { Hint, Icon, Skeleton, Surface } from '~/ui';
import styles from './Section.module.css';

export interface SectionProps {
  title: string;
  /** Help for the whole group, behind an info button beside the title. */
  hint?: string | undefined;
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

/**
 * One group of settings: its title and "Saved" status, and its controls on a card. The title
 * stands above the card, and beside it where the window is wide.
 */
export function Section(props: SectionProps) {
  const app = useApp();
  const id = createUniqueId();
  return (
    <section class={styles.section} aria-labelledby={id}>
      <div class={styles.head}>
        <h2 id={id} class={styles.title}>
          {props.title}
        </h2>
        <Show when={props.hint}>
          {(text) => <Hint label={`About ${props.title}`} text={text()} />}
        </Show>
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

/** A group on its way, in its shape. Decorative: the page says that it is loading. */
export function SectionSkeleton() {
  return (
    <div class={styles.section} aria-hidden="true">
      <div class={styles.head}>
        <Skeleton width="var(--width-phrase)" height="var(--text-lead)" />
      </div>
      <Surface>
        <div class={styles.coming}>
          <Skeleton width="55%" />
          <Skeleton height="var(--size-touch)" />
          <Skeleton width="35%" />
        </div>
      </Surface>
    </div>
  );
}
