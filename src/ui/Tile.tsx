import { Icon, type IconName } from './Icon';
import styles from './Tile.module.css';

export interface TileProps {
  icon: IconName;
  /** accent: this one waits for the learner. quiet: everything else. */
  tone?: 'quiet' | 'accent' | undefined;
  /** Work is running on it: the tile pulses slowly. */
  busy?: boolean | undefined;
  class?: string | undefined;
}

/**
 * An icon on a small square at the start of a row: what kind of thing the row is, seen before
 * its words are read. Decorative, so the row says the kind in words too.
 */
export function Tile(props: TileProps) {
  return (
    <span
      class={[
        styles.tile,
        props.tone === 'accent' && styles.accent,
        props.busy && styles.busy,
        props.class,
      ]}
    >
      <Icon name={props.icon} />
    </span>
  );
}
