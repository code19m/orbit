import { createEffect, createSignal, Match, Show, Switch, untrack } from 'solid-js';
import { captureItem, removeItem } from '~/data/items';
import { type ItemKind, LIMITS } from '~/domain/model';
import { needsConnection, SAVE_FAILED, UNDO_FAILED } from '~/features/common';
import { useApp } from '~/features/context';
import { VoiceTextField } from '~/features/voice';
import { Button, Disclosure, SegmentedControl, type SegmentOption, Sheet, showToast } from '~/ui';
import styles from './CaptureSheet.module.css';
import { createPasteMany, PasteMany, PasteManySave } from './PasteMany';

type KindChoice = 'auto' | ItemKind;

/** Short words, so the four fit side by side on a phone. */
const KINDS: readonly SegmentOption<KindChoice>[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'vocab', label: 'Word' },
  { value: 'grammar', label: 'Grammar' },
  { value: 'question', label: 'Question' },
];
const KIND_HINT = 'Auto lets the AI decide. Word is also for phrases.';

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
  const [saving, setSaving] = createSignal(false);
  const [failure, setFailure] = createSignal<string | null>(null);
  // Read by the handler: the signal shows a new value only after the next flush.
  let inFlight = false;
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

  // Each time it opens, the sheet starts without the last save's message, on one item, or on
  // Paste many when only Paste many holds text (the lines a save left, say).
  createEffect(
    () => props.open,
    (open) => {
      if (!open) return;
      // What the fields hold as it opens: typing later must not switch the mode.
      const pasteOnly = untrack(() => blank() && many.lines().length > 0);
      setMode(pasteOnly ? 'many' : 'one');
      setFailure(null);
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

  const save = async (event: SubmitEvent) => {
    event.preventDefault();
    if (blank() || inFlight || !app.online()) return;
    inFlight = true;
    setSaving(true);
    setFailure(null);
    const typed = { text: text(), sentence: sentence(), source: source(), kind: kind() };
    try {
      const id = await captureItem(
        app.store,
        {
          text: typed.text,
          source: 'text',
          context: {
            ...(typed.sentence.trim() && { sentence: typed.sentence.trim() }),
            ...(typed.source.trim() && { source: typed.source.trim() }),
          },
          kind: typed.kind === 'auto' ? null : typed.kind,
        },
        app.now(),
      );
      // Words typed while saving stay for the next capture.
      if (text() === typed.text) setText('');
      if (sentence() === typed.sentence) setSentence('');
      if (source() === typed.source) setSource('');
      if (kind() === typed.kind) setKind('auto');
      setWithContext(false);
      close();
      showToast({
        message: 'Saved. The AI is drafting the card.',
        action: {
          label: 'Undo',
          onAction: () => {
            removeItem(app.store, id).catch(() => showToast({ message: UNDO_FAILED }));
          },
        },
      });
    } catch {
      // The sheet stays as it was, and says so next to the text. Closed meanwhile, a toast
      // says it instead.
      if (props.open) setFailure(SAVE_FAILED);
      else showToast({ message: SAVE_FAILED });
    } finally {
      inFlight = false;
      setSaving(false);
    }
  };

  const description = () => (app.online() ? undefined : needsConnection('Saving'));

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
            <Button
              type="submit"
              form={FORM_ID}
              block
              shortcut="↵"
              busy={saving()}
              disabled={blank() || !app.online()}
            >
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
              placeholder="Word, phrase, rule or question"
              value={text()}
              onChange={setText}
              ref={(node) => {
                field = node;
              }}
              maxLength={LIMITS.itemText}
              enterKeyHint="done"
              description={description()}
            />
            <Disclosure title="Add context" open={withContext()} onOpenChange={setWithContext}>
              <div class={styles.context}>
                <VoiceTextField
                  label="Sentence"
                  placeholder="The sentence it came from"
                  value={sentence()}
                  onChange={setSentence}
                  maxLength={LIMITS.contextSentence}
                  enterKeyHint="done"
                />
                <VoiceTextField
                  label="Source"
                  placeholder="A page or a book"
                  value={source()}
                  onChange={setSource}
                  maxLength={LIMITS.contextSource}
                  enterKeyHint="done"
                />
              </div>
            </Disclosure>
            <SegmentedControl
              label="Kind"
              hint={KIND_HINT}
              options={KINDS}
              value={kind()}
              onChange={setKind}
            />
            <Show when={failure()}>
              {(message) => (
                <p class={styles.failure} role="alert">
                  {message()}
                </p>
              )}
            </Show>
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
