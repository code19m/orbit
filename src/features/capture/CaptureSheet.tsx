import { createEffect, createSignal, Match, Switch, untrack } from 'solid-js';
import { ITEM_KINDS, type ItemKind, LIMITS } from '~/domain/model';
import { KIND_LABELS } from '~/features/card';
import { saveCapture } from '~/features/common';
import { useApp } from '~/features/context';
import { VoiceTextField } from '~/features/voice';
import { Button, Disclosure, SegmentedControl, type SegmentOption, Sheet, showToast } from '~/ui';
import styles from './CaptureSheet.module.css';
import { createPasteMany, PasteMany, PasteManySave } from './PasteMany';

type KindChoice = 'auto' | ItemKind;

const KINDS: readonly SegmentOption<KindChoice>[] = [
  { value: 'auto', label: 'Let the AI decide' },
  ...ITEM_KINDS.map((kind) => ({ value: kind, label: KIND_LABELS[kind] })),
];

/** The form the footer's Save button submits; the sheet is on the page once. */
const FORM_ID = 'capture-form';

export interface CaptureSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * The capture sheet (screens.md §5): one item with optional context and kind, or many pasted
 * lines. What was typed stays while the app is open, so closing the sheet by mistake loses
 * nothing; a save clears it.
 */
export function CaptureSheet(props: CaptureSheetProps) {
  const app = useApp();
  const [mode, setMode] = createSignal<'one' | 'many'>('one');
  const [text, setText] = createSignal('');
  const [sentence, setSentence] = createSignal('');
  const [source, setSource] = createSignal('');
  const [kind, setKind] = createSignal<KindChoice>('auto');
  const [withContext, setWithContext] = createSignal(false);
  let field: HTMLInputElement | HTMLTextAreaElement | undefined;
  let pasteField: HTMLInputElement | HTMLTextAreaElement | undefined;

  const blank = () => text().trim() === '';
  const focusField = (shown = mode()) => (shown === 'one' ? field : pasteField)?.focus();
  const close = () => props.onOpenChange(false);
  const many = createPasteMany(
    () => props.open,
    (saved) => {
      close();
      showToast({
        message:
          saved === 1
            ? 'Saved. The AI is drafting the card.'
            : `Saved ${saved} items. The AI is drafting the cards.`,
      });
    },
  );

  // Each time it opens, the sheet starts on one item, or on Paste many when only Paste many
  // holds text (the lines a save left, say).
  createEffect(
    () => props.open,
    (open) => {
      if (!open) return;
      // What the fields hold as it opens: typing later must not switch the mode.
      const pasteOnly = untrack(() => blank() && many.lines().length > 0);
      setMode(pasteOnly ? 'many' : 'one');
      many.clearNotice();
    },
  );
  // Switching between one item and Paste many removes the control that had focus.
  createEffect(
    () => mode(),
    (shown, previous) => {
      if (previous !== undefined) focusField(shown);
    },
  );

  const save = (event: SubmitEvent) => {
    event.preventDefault();
    if (blank()) return;
    const context = {
      ...(sentence().trim() && { sentence: sentence().trim() }),
      ...(source().trim() && { source: source().trim() }),
    };
    const chosen = kind();
    saveCapture(app, {
      text: text(),
      source: 'text',
      context,
      kind: chosen === 'auto' ? null : chosen,
    });
    setText('');
    setSentence('');
    setSource('');
    setKind('auto');
    setWithContext(false);
    close();
  };

  return (
    <Sheet
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={mode() === 'one' ? 'Capture' : 'Paste many'}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        focusField();
      }}
      footer={
        <Switch>
          <Match when={mode() === 'one'}>
            <Button type="submit" form={FORM_ID} block disabled={blank()}>
              Save
            </Button>
          </Match>
          <Match when={mode() === 'many'}>
            <PasteManySave state={many} formId={FORM_ID} />
          </Match>
        </Switch>
      }
    >
      <Switch>
        <Match when={mode() === 'one'}>
          <form id={FORM_ID} class={styles.form} onSubmit={save}>
            <VoiceTextField
              label="Text"
              placeholder="A word, phrase, rule or question"
              value={text()}
              onChange={setText}
              ref={(node) => {
                field = node;
              }}
              maxLength={LIMITS.itemText}
              enterKeyHint="done"
            />
            <Disclosure title="Add context" open={withContext()} onOpenChange={setWithContext}>
              <div class={styles.context}>
                <VoiceTextField
                  label="Sentence"
                  description="The sentence it came from."
                  value={sentence()}
                  onChange={setSentence}
                  maxLength={LIMITS.contextSentence}
                  enterKeyHint="done"
                />
                <VoiceTextField
                  label="Source"
                  description="A page or a book."
                  value={source()}
                  onChange={setSource}
                  maxLength={LIMITS.contextSource}
                  enterKeyHint="done"
                />
              </div>
            </Disclosure>
            <SegmentedControl label="Kind" options={KINDS} value={kind()} onChange={setKind} />
            <Button
              variant="ghost"
              size="small"
              class={styles.switch}
              onClick={() => setMode('many')}
            >
              Paste many
            </Button>
          </form>
        </Match>
        <Match when={mode() === 'many'}>
          <PasteMany
            state={many}
            formId={FORM_ID}
            ref={(node) => {
              pasteField = node;
            }}
            onBack={() => setMode('one')}
          />
        </Match>
      </Switch>
    </Sheet>
  );
}
