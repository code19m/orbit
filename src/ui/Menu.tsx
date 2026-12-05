import { DropdownMenu } from '@kobalte/core/dropdown-menu';
import { For, Show } from 'solid-js';
import { Icon, type IconName } from './Icon';
import iconButtonStyles from './IconButton.module.css';
import styles from './Menu.module.css';

export interface MenuItem {
  /** Unique in its menu: it also keeps the item, and keyboard focus on it, across updates. */
  label: string;
  icon?: IconName | undefined;
  /** Destructive actions are red and listed last. */
  danger?: boolean | undefined;
  disabled?: boolean | undefined;
  onSelect: () => void;
}

export interface MenuProps {
  /** Accessible name of the trigger, for example "More actions". */
  label: string;
  icon?: IconName | undefined;
  items: readonly MenuItem[];
  /** Trigger style: ghost on surfaces, shell on the navy header. */
  variant?: 'ghost' | 'shell' | undefined;
}

/**
 * The gap between the trigger and the menu: `--space-1`, 4 px. Kobalte places the menu from
 * script and takes the gap as a number of pixels, which a CSS token cannot be passed as.
 */
const GUTTER_PX = 4;

/** An overflow menu behind an icon button. */
export function Menu(props: MenuProps) {
  return (
    <DropdownMenu placement="bottom-end" gutter={GUTTER_PX}>
      <DropdownMenu.Trigger
        class={[iconButtonStyles.button, iconButtonStyles[props.variant ?? 'ghost']]}
        aria-label={props.label}
        title={props.label}
      >
        <Icon name={props.icon ?? 'more'} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content class={styles.content}>
          {/* Keyed by label: a new list of equal items keeps the elements, so an open menu
              keeps its keyboard position. */}
          <For each={props.items} keyed={(item) => item.label}>
            {(item) => (
              <DropdownMenu.Item
                class={[styles.item, item().danger && styles.danger]}
                disabled={item().disabled ?? false}
                onSelect={() => item().onSelect()}
              >
                <Show when={item().icon}>
                  {(name) => <Icon name={name()} class={styles.icon} />}
                </Show>
                <DropdownMenu.ItemLabel>{item().label}</DropdownMenu.ItemLabel>
              </DropdownMenu.Item>
            )}
          </For>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu>
  );
}
