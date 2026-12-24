import type { JSX } from '@solidjs/web';
import { Repeat, Show } from 'solid-js';
import { Icon } from './Icon';
import styles from './Rows.module.css';
import { Skeleton } from './Shimmer';

export interface RowsProps {
  /** The list's accessible name, such as "Inbox items". */
  label?: string | undefined;
  ref?: ((element: HTMLUListElement) => void) | undefined;
  class?: string | undefined;
  /** `Row`s. */
  children: JSX.Element;
}

/**
 * A list of things to open, one row each, inside a Surface or a Panel with padding="none".
 * The rows share the list's columns, so their values line up from row to row. The list looks at
 * its own width, not the window's: in a narrow column its rows stack as they do on a phone.
 */
export function Rows(props: RowsProps) {
  return (
    <div class={[styles.box, props.class]}>
      <ul class={styles.rows} aria-label={props.label} ref={(element) => props.ref?.(element)}>
        {props.children}
      </ul>
    </div>
  );
}

export interface RowProps {
  /** Where the row leads. The whole row is the link. */
  href?: string | undefined;
  /** A Tile. */
  leading?: JSX.Element | undefined;
  title: JSX.Element;
  /** The title's id, for a control in the footer to name. */
  titleId?: string | undefined;
  /** One line under the title. */
  description?: JSX.Element | undefined;
  /** `RowValue`s, at most two: at the row's end where there is room, else under the title. */
  values?: JSX.Element | undefined;
  /** Under the row, outside its link: what the row says or does besides opening. */
  footer?: JSX.Element | undefined;
}

/** One row of `Rows`. A part that is left out, or that shows nothing, takes no room (:empty). */
export function Row(props: RowProps) {
  const content = () => (
    <>
      <span class={styles.leading}>{props.leading}</span>
      <span id={props.titleId} class={styles.title}>
        {props.title}
      </span>
      <span class={styles.description}>{props.description}</span>
      <span class={styles.values}>{props.values}</span>
    </>
  );
  return (
    <li class={styles.row}>
      <Show when={props.href} fallback={<div class={styles.main}>{content()}</div>}>
        {(href) => (
          <a href={href()} class={[styles.main, styles.link]}>
            {content()}
            <Icon name="chevron-right" class={styles.chevron} />
          </a>
        )}
      </Show>
      <div class={styles.footer}>{props.footer}</div>
    </li>
  );
}

export interface RowValueProps {
  /** Shown only where the row has room for it; screen readers always hear it. */
  secondary?: boolean | undefined;
  children: JSX.Element;
}

/** A short value of a row, such as its state or when it is due. */
export function RowValue(props: RowValueProps) {
  return <span class={[styles.value, props.secondary && styles.secondary]}>{props.children}</span>;
}

/** Rows on their way, in the rows' shape. Decorative: the list says that it is loading. */
export function RowsSkeleton(props: { count: number }) {
  return (
    <div class={styles.box} aria-hidden="true">
      <div class={styles.rows}>
        <Repeat count={props.count}>
          {() => (
            <div class={styles.row}>
              <div class={styles.main}>
                <span class={styles.leading}>
                  <Skeleton width="var(--size-tile)" height="var(--size-tile)" />
                </span>
                <span class={styles.title}>
                  <Skeleton width="45%" />
                </span>
                <span class={[styles.description, styles.coming]}>
                  <Skeleton width="70%" />
                </span>
              </div>
            </div>
          )}
        </Repeat>
      </div>
    </div>
  );
}
