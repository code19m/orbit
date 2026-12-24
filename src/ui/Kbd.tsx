import styles from './Kbd.module.css';

/**
 * The key that does the same as the control it sits in, shown where there is a keyboard and a
 * pointer. A picture for the eye only: the control keeps its own name, and the shortcuts sheet
 * lists every key for screen readers.
 */
export function Kbd(props: { children: string; class?: string | undefined }) {
  return (
    <span class={[styles.kbd, props.class]} aria-hidden="true">
      {props.children}
    </span>
  );
}
