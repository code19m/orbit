import { createSignal, For, flush, Show } from 'solid-js';
import { languageName } from '~/ai/prompts';
import type { LanguageCode } from '~/domain/content';
import { LIMITS } from '~/domain/model';
import { needsConnection } from '~/features/common';
import { useApp } from '~/features/context';
import { Button, IconButton, Select } from '~/ui';
import { languagesToAdd } from './languages';
import { Section } from './Section';
import type { Saver } from './saver';
import styles from './Translations.module.css';

interface RowButtons {
  up?: HTMLButtonElement;
  down?: HTMLButtonElement;
  remove?: HTMLButtonElement;
}

/**
 * Translation languages (screens.md §9): an ordered list of up to three. Moving or removing a
 * language moves the rows, so focus is put back where the learner was working.
 */
export function Translations(props: { saver: Saver }) {
  const app = useApp();
  const languages = () => props.saver.shown().translationLanguages;
  const full = () => languages().length >= LIMITS.translationLanguages;
  const [choice, setChoice] = createSignal<LanguageCode | ''>('');
  const rows = new Map<LanguageCode, RowButtons>();
  let picker: HTMLSelectElement | undefined;

  const write = (next: LanguageCode[]) => {
    void props.saver.save('translations', { translationLanguages: next });
    // The rows change now, so focus can follow them.
    flush();
  };

  const move = (code: LanguageCode, by: -1 | 1) => {
    const next = [...languages()];
    const from = next.indexOf(code);
    const to = from + by;
    if (from < 0 || to < 0 || to >= next.length) return;
    next.splice(from, 1);
    next.splice(to, 0, code);
    write(next);
    // Focus stays on the moved language: on the same button, or on the other one when the
    // language reached the end of the list and this button turned disabled.
    const row = rows.get(code);
    const atEnd = by < 0 ? to === 0 : to === next.length - 1;
    const same = by < 0 ? row?.up : row?.down;
    const other = by < 0 ? row?.down : row?.up;
    (atEnd ? other : same)?.focus();
  };

  const remove = (code: LanguageCode) => {
    const before = languages();
    const at = before.indexOf(code);
    const next = before.filter((other) => other !== code);
    write(next);
    rows.delete(code);
    // Focus goes to the language that took its place, else the one above, else the picker.
    const neighbour = next[at] ?? next[at - 1];
    (neighbour === undefined ? picker : rows.get(neighbour)?.remove)?.focus();
  };

  const add = (event: SubmitEvent) => {
    event.preventDefault();
    const code = choice();
    if (code === '' || full() || languages().includes(code)) return;
    write([...languages(), code]);
    setChoice('');
    flush();
    // Add turns disabled once the picker is empty again; focus stays in the picker to add
    // another language, or moves to the new row when the list is full.
    (picker?.isConnected ? picker : rows.get(code)?.up)?.focus();
  };

  return (
    <Section
      title="Translations"
      saved={props.saver.saved() === 'translations'}
      offline={needsConnection('Saving')}
    >
      <p class={styles.note}>New drafts use these languages. Existing cards keep theirs.</p>
      <Show
        when={languages().length > 0}
        fallback={<p class={styles.empty}>No languages. New drafts will have no translations.</p>}
      >
        <ol class={styles.list} aria-label="Translation languages, in order">
          <For each={languages()}>
            {(code, index) => {
              const name = () => languageName(code);
              const buttons: RowButtons = {};
              rows.set(code, buttons);
              return (
                <li class={styles.row}>
                  <span class={styles.name}>{name()}</span>
                  <IconButton
                    icon="arrow-up"
                    label={`Move ${name()} up`}
                    disabled={!app.online() || index() === 0}
                    ref={(node) => {
                      buttons.up = node;
                    }}
                    onClick={() => move(code, -1)}
                  />
                  <IconButton
                    icon="arrow-down"
                    label={`Move ${name()} down`}
                    disabled={!app.online() || index() === languages().length - 1}
                    ref={(node) => {
                      buttons.down = node;
                    }}
                    onClick={() => move(code, 1)}
                  />
                  <IconButton
                    icon="x"
                    label={`Remove ${name()}`}
                    disabled={!app.online()}
                    ref={(node) => {
                      buttons.remove = node;
                    }}
                    onClick={() => remove(code)}
                  />
                </li>
              );
            }}
          </For>
        </ol>
      </Show>
      <Show
        when={!full()}
        fallback={
          <p class={styles.empty}>
            You can have up to {LIMITS.translationLanguages} languages. Remove one to add another.
          </p>
        }
      >
        <form class={styles.add} onSubmit={add}>
          <Select
            label="Add a language"
            placeholder="Choose a language"
            options={languagesToAdd(languages())}
            value={choice()}
            onChange={setChoice}
            disabled={!app.online()}
            ref={(node) => {
              picker = node;
            }}
            class={styles.picker}
          />
          <Button
            type="submit"
            variant="secondary"
            size="medium"
            icon="plus"
            disabled={!app.online() || choice() === ''}
            class={styles.addButton}
          >
            Add
          </Button>
        </form>
      </Show>
    </Section>
  );
}
