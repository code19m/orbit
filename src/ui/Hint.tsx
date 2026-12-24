import { Popover } from '@kobalte/core/popover';
import { createUniqueId } from 'solid-js';
import styles from './Hint.module.css';
import { Icon } from './Icon';

export interface HintProps {
  /** The label or title it stands beside. It names the button: "About Accent". */
  about: string;
  /** One or two short sentences. */
  text: string;
}

/** The gap between the button and its bubble: `--space-1`, which Kobalte takes in pixels. */
const GUTTER_PX = 4;

/**
 * Help that waits behind an info button, so the screen itself stays quiet (DESIGN.md, Hint).
 * It opens on a press, not on hover, so it works the same by touch, mouse and keyboard; Escape,
 * a press outside or moving on closes it. The text is also the button's description, so a
 * screen reader reads it with the button, whether the bubble is open or not.
 */
export function Hint(props: HintProps) {
  const id = createUniqueId();
  const label = () => `About ${props.about}`;
  return (
    <>
      <Popover placement="top" gutter={GUTTER_PX}>
        <Popover.Trigger class={styles.trigger} aria-label={label()} aria-describedby={id}>
          <Icon name="info" size="small" />
        </Popover.Trigger>
        <Popover.Portal>
          {/* An open sheet hides what is outside it from screen readers, but not this layer: the
              bubble of a hint inside the sheet is out there too. */}
          <Popover.Content data-kb-top-layer="" class={styles.bubble} aria-label={label()}>
            {props.text}
          </Popover.Content>
        </Popover.Portal>
      </Popover>
      <span id={id} hidden>
        {props.text}
      </span>
    </>
  );
}
