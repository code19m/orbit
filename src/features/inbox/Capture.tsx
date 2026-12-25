import { createSignal, createUniqueId, onSettled, Show } from 'solid-js';
import type { Capture } from '~/data/items';
import type { Item } from '~/data/schemas';
import { LIMITS } from '~/domain/model';
import { needsConnection } from '~/features/common';
import { VoiceTextField } from '~/features/voice';
import { commandKey } from '~/platform';
import { Button } from '~/ui';
import styles from './Capture.module.css';

/** The capture's fields as the edit form holds them; an empty context field is left out. */
export interface CaptureFields {
  text: string;
  sentence: string;
  source: string;
}

export function captureFields(item: Item): CaptureFields {
  return {
    text: item.text,
    sentence: item.context.sentence ?? '',
    source: item.context.source ?? '',
  };
}

type EditedCapture = Pick<Capture, 'text' | 'context'>;

export interface CaptureSectionProps {
  item: Item;
  /** The fields as they were when Edit was pressed; null while not editing. */
  editing: CaptureFields | null;
  onEdit: () => void;
  onCancel: () => void;
  /** Saves the edit, which drafts the card again. Resolves false when it failed. */
  onSave: (capture: EditedCapture) => Promise<boolean>;
  saving: boolean;
  online: boolean;
}

/** What was captured, with Edit (screens.md §6, item step 1). */
export function CaptureSection(props: CaptureSectionProps) {
  const headingId = createUniqueId();
  let editButton: HTMLButtonElement | undefined;
  // The form leaves the page on close; focus goes back to Edit, not to the page.
  const refocus = () => queueMicrotask(() => editButton?.focus());

  return (
    <section class={styles.capture} aria-labelledby={headingId}>
      <div class={styles.head}>
        <h2 id={headingId} class={styles.label}>
          Captured
        </h2>
        <Show when={props.editing === null}>
          <Button
            ref={(node: HTMLButtonElement) => {
              editButton = node;
            }}
            variant="ghost"
            size="small"
            icon="pencil"
            disabled={!props.online}
            onClick={() => props.onEdit()}
          >
            Edit
          </Button>
        </Show>
      </div>
      <Show
        when={props.editing}
        fallback={
          <>
            <p class={styles.text}>{props.item.text}</p>
            <Show when={props.item.context.sentence}>
              {(sentence) => <p class={styles.sentence}>“{sentence()}”</p>}
            </Show>
            <Show when={props.item.context.source}>
              {(source) => (
                <p class={styles.source}>
                  <span class="visually-hidden">Source: </span>
                  <Source value={source()} />
                </p>
              )}
            </Show>
            <Show when={!props.online}>
              <p class={styles.hint}>{needsConnection('Editing')}</p>
            </Show>
          </>
        }
      >
        {(initial) => (
          <CaptureForm
            initial={initial()}
            saving={props.saving}
            online={props.online}
            onCancel={() => {
              props.onCancel();
              refocus();
            }}
            onSave={async (capture) => {
              const saved = await props.onSave(capture);
              if (saved) refocus();
              return saved;
            }}
          />
        )}
      </Show>
    </section>
  );
}

/** A source is a page or a book: a web address becomes a link. */
function Source(props: { value: string }) {
  const isLink = () => /^https?:\/\/\S+$/i.test(props.value);
  return (
    <Show when={isLink()} fallback={props.value}>
      <a class={styles.link} href={props.value} target="_blank" rel="noreferrer">
        {props.value}
      </a>
    </Show>
  );
}

function CaptureForm(props: {
  initial: CaptureFields;
  saving: boolean;
  online: boolean;
  onCancel: () => void;
  onSave: (capture: EditedCapture) => Promise<boolean>;
}) {
  // Seeded from the capture as it was when Edit was pressed; a change from another device
  // meanwhile does not overwrite what the learner is typing.
  const [text, setText] = createSignal(() => props.initial.text);
  const [sentence, setSentence] = createSignal(() => props.initial.sentence);
  const [source, setSource] = createSignal(() => props.initial.source);
  const blank = () => text().trim() === '';
  let field: HTMLInputElement | HTMLTextAreaElement | undefined;
  // The form opens in place of the capture; the learner starts typing in it.
  onSettled(() => {
    field?.focus();
  });

  const save = async (event?: Event) => {
    event?.preventDefault();
    if (blank() || props.saving || !props.online) return;
    const fields = { text: text().trim(), sentence: sentence().trim(), source: source().trim() };
    const unchanged =
      fields.text === props.initial.text.trim() &&
      fields.sentence === props.initial.sentence.trim() &&
      fields.source === props.initial.source.trim();
    // Nothing changed: no new draft.
    if (unchanged) {
      props.onCancel();
      return;
    }
    const context: EditedCapture['context'] = {};
    if (fields.sentence !== '') context.sentence = fields.sentence;
    if (fields.source !== '') context.source = fields.source;
    await props.onSave({ text: fields.text, context });
  };

  // Escape cancels; ⌘/Ctrl+Enter saves, even from a field (screens.md §1).
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      props.onCancel();
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void save();
    }
  };

  return (
    <form class={styles.form} onSubmit={save} onKeyDown={onKeyDown}>
      <VoiceTextField
        label="Text"
        writes="entry"
        multiline
        rows={2}
        value={text()}
        onChange={setText}
        maxLength={LIMITS.itemText}
        required
        ref={(node) => {
          field = node;
        }}
        description="Saving drafts the card again."
      />
      <VoiceTextField
        label="Sentence"
        multiline
        rows={2}
        value={sentence()}
        onChange={setSentence}
        maxLength={LIMITS.contextSentence}
      />
      <VoiceTextField
        label="Source"
        writes="name"
        value={source()}
        onChange={setSource}
        maxLength={LIMITS.contextSource}
        placeholder="A page or a book"
      />
      <div class={styles.actions}>
        <Button
          type="submit"
          variant="secondary"
          size="medium"
          shortcut={`${commandKey()} ↵`}
          busy={props.saving}
          disabled={blank() || !props.online}
        >
          Save
        </Button>
        <Button variant="ghost" size="medium" onClick={() => props.onCancel()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
