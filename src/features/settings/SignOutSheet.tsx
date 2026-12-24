import { Button, Sheet } from '~/ui';
import styles from './Sheets.module.css';

const changes = (count: number) => `${count} ${count === 1 ? 'change' : 'changes'}`;

export interface SignOutSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** How many changes are not saved. It stays after the sheet closes, for the exit animation. */
  count: number;
  busy: boolean;
  onSignOut: () => void;
}

/** Asks before a sign-out that loses changes the server does not have yet (screens.md §9). */
export function SignOutSheet(props: SignOutSheetProps) {
  let cancel: HTMLButtonElement | undefined;
  return (
    <Sheet
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={`Sign out and lose ${changes(props.count)}?`}
      // Start on Cancel, the choice that loses nothing.
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        cancel?.focus();
      }}
      footer={
        <div class={styles.actions}>
          <Button
            variant="secondary"
            size="medium"
            ref={(node: HTMLButtonElement) => {
              cancel = node;
            }}
            onClick={() => props.onOpenChange(false)}
            class={styles.action}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            size="medium"
            icon="log-out"
            busy={props.busy}
            onClick={() => props.onSignOut()}
            class={styles.action}
          >
            Sign out
          </Button>
        </div>
      }
    >
      <p class={styles.note}>
        {props.count === 1
          ? 'It is not saved yet. Orbit saves it when you are back online.'
          : 'They are not saved yet. Orbit saves them when you are back online.'}
      </p>
    </Sheet>
  );
}
