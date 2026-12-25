import { type Accessor, createMemo, createSignal } from 'solid-js';
import { PartialSaveError } from '~/data/batch';
import { captureMany } from '~/data/items';
import { PASTE_MANY_MAX, splitLines, unsavedLines } from '~/domain/capture';
import { needsConnection, SAVE_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { VoiceTextField } from '~/features/voice';
import { Button, showToast } from '~/ui';
import styles from './PasteMany.module.css';

const items = (count: number) => (count === 1 ? '1 item' : `${count} items`);

interface Notice {
  message: string;
  /** A failure reads a little heavier; both are announced the same way. */
  failed: boolean;
}

export interface PasteManyState {
  text: Accessor<string>;
  setText: (text: string) => void;
  /** The items a save would create now, at most {@link PASTE_MANY_MAX}. */
  lines: Accessor<string[]>;
  /** More lines wait than one save takes. */
  more: Accessor<boolean>;
  saving: Accessor<boolean>;
  notice: Accessor<Notice | null>;
  clearNotice: () => void;
  save: (event: SubmitEvent) => Promise<void>;
}

/**
 * "Paste many" (screens.md §5): one item per line. After a save, the field keeps only the
 * lines that were not saved, so a second save never makes the same item twice.
 * `onDone` gets the number saved when nothing is left to save. What a save says shows in the
 * sheet, or as a toast when the sheet was closed while it saved (`isOpen`).
 */
export function createPasteMany(
  isOpen: Accessor<boolean>,
  onDone: (saved: number) => void,
): PasteManyState {
  const app = useApp();
  const [text, setText] = createSignal('');
  const [saving, setSaving] = createSignal(false);
  const [notice, setNotice] = createSignal<Notice | null>(null);
  const tell = (next: Notice) => {
    if (isOpen()) setNotice(next);
    else showToast({ message: next.message });
  };
  const lines = createMemo(() => splitLines(text()));
  const more = createMemo(
    () => lines().length === PASTE_MANY_MAX && splitLines(unsavedLines(text(), lines())).length > 0,
  );
  // Read by the handler: the signal shows a new value only after the next flush.
  let inFlight = false;

  const save = async (event: SubmitEvent) => {
    event.preventDefault();
    const batch = lines();
    if (batch.length === 0 || inFlight || !app.online()) return;
    inFlight = true;
    setSaving(true);
    setNotice(null);
    let saved = 0;
    try {
      await captureMany(app.store, batch, app.now());
      saved = batch.length;
    } catch (error) {
      if (error instanceof PartialSaveError) {
        saved = error.saved;
        tell({
          message: `Saved ${error.saved} of ${error.total}. Try again to save the rest.`,
          failed: true,
        });
      } else {
        tell({ message: SAVE_FAILED, failed: true });
      }
    } finally {
      inFlight = false;
      setSaving(false);
    }
    if (saved === 0) return;
    // From the field as it is now: lines typed while saving stay.
    const rest = unsavedLines(text(), batch.slice(0, saved));
    const left = splitLines(rest).length > 0;
    setText(left ? rest : '');
    // A partial save already said how many were saved.
    if (saved < batch.length) return;
    if (left) {
      tell({ message: `Saved ${items(saved)}. Save again for the rest.`, failed: false });
    } else {
      onDone(saved);
    }
  };

  return {
    text,
    setText,
    lines,
    more,
    saving,
    notice,
    clearNotice: () => setNotice(null),
    save,
  };
}

export interface PasteManyProps {
  state: PasteManyState;
  formId: string;
  ref: (element: HTMLInputElement | HTMLTextAreaElement) => void;
  onBack: () => void;
}

/** The Paste many form: a large field, the live count and what the last save did. */
export function PasteMany(props: PasteManyProps) {
  const app = useApp();
  return (
    <form id={props.formId} class={styles.form} onSubmit={(event) => props.state.save(event)}>
      <VoiceTextField
        label="Items"
        writes="entries"
        multiline
        rows={8}
        value={props.state.text()}
        onChange={(text) => props.state.setText(text)}
        ref={props.ref}
        description={app.online() ? 'One item per line.' : needsConnection('Saving')}
      />
      <div class={styles.meta}>
        <p class={styles.count}>
          {props.state.more()
            ? `${items(PASTE_MANY_MAX)}, the most at once. The rest stay here for the next save.`
            : items(props.state.lines().length)}
        </p>
        {/* Always on the page, so a screen reader announces each new message. */}
        <p class={props.state.notice()?.failed ? styles.failure : styles.notice} role="status">
          {props.state.notice()?.message}
        </p>
      </div>
      <Button
        variant="ghost"
        size="small"
        icon="arrow-left"
        class={styles.switch}
        onClick={() => props.onBack()}
      >
        Add one item
      </Button>
    </form>
  );
}

/** The footer's Save button for Paste many: "Save 12 items". */
export function PasteManySave(props: { state: PasteManyState; formId: string }) {
  const app = useApp();
  const count = () => props.state.lines().length;
  return (
    <Button
      type="submit"
      form={props.formId}
      block
      busy={props.state.saving()}
      disabled={count() === 0 || !app.online()}
    >
      {count() === 0 ? 'Save' : `Save ${items(count())}`}
    </Button>
  );
}
