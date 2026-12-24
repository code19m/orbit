import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { ItemKind } from '~/domain/model';
import { KIND_ICONS, KIND_LABELS } from '~/features/item-row';
import { Surface, Tag } from '~/ui';
import styles from './CardPanel.module.css';

export interface CardPanelProps {
  /** A heading before the kind, such as "Draft". */
  title?: JSX.Element | undefined;
  /** The card's kind, once it is known. */
  kind?: ItemKind | undefined;
  /** At the end of the first line, such as Edit card. */
  actions?: JSX.Element | undefined;
  /** The card, its fields, or what happened to it. */
  children: JSX.Element;
}

/** The white sheet a card lies on: what kind of card it is, what can be done, then the card. */
export function CardPanel(props: CardPanelProps) {
  return (
    <Surface class={styles.panel}>
      <div class={styles.head}>
        {props.title}
        <Show when={props.kind}>
          {(kind) => (
            <Tag icon={KIND_ICONS[kind()]} class={styles.kind}>
              {KIND_LABELS[kind()]}
            </Tag>
          )}
        </Show>
        <div class={styles.actions}>{props.actions}</div>
      </div>
      {props.children}
    </Surface>
  );
}
