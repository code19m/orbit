import { Collapsible } from '@kobalte/core/collapsible';
import type { JSX } from '@solidjs/web';
import styles from './Disclosure.module.css';
import { Icon } from './Icon';

export interface DisclosureProps {
  /** The always-visible heading, for example "Practice sentences 8". */
  title: JSX.Element;
  open?: boolean | undefined;
  defaultOpen?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  children: JSX.Element;
  class?: string | undefined;
}

/** A section that shows or hides its content; the height animates. */
export function Disclosure(props: DisclosureProps) {
  return (
    <Collapsible
      class={[styles.root, props.class]}
      {...(props.open !== undefined && { open: props.open })}
      defaultOpen={props.defaultOpen ?? false}
      onOpenChange={(open) => props.onOpenChange?.(open)}
    >
      <Collapsible.Trigger class={styles.trigger}>
        <span class={styles.title}>{props.title}</span>
        <Icon name="chevron-down" class={styles.chevron} />
      </Collapsible.Trigger>
      <Collapsible.Content class={styles.content}>
        <div class={styles.inner}>{props.children}</div>
      </Collapsible.Content>
    </Collapsible>
  );
}
