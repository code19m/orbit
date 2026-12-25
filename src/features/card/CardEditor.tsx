import { Dynamic, type JSX } from '@solidjs/web';
import {
  createContext,
  createMemo,
  createSignal,
  For,
  Match,
  Show,
  Switch,
  useContext,
} from 'solid-js';
import {
  type GrammarContent,
  type LanguageCode,
  LIST_LIMITS,
  type QuestionContent,
  TEXT_LIMITS,
  type VocabContent,
} from '~/domain/content';
import { type CardContent, type ContentCheck, checkContent } from '~/domain/edit';
import type { Writing } from '~/domain/voice';
import { languageName } from '~/features/common';
import { useApp } from '~/features/context';
import { VoiceTextField } from '~/features/voice';
import { Disclosure, ListEditor, Switch as Toggle } from '~/ui';
import styles from './CardEditor.module.css';
import view from './CardView.module.css';
import { useEditLanguages } from './languages';

const MAX = TEXT_LIMITS;
const SIZE = LIST_LIMITS;

export interface CardEditorProps {
  card: CardContent;
  /** Every edit, as the whole card. Nothing is saved here: the caller decides when. */
  onChange: (card: CardContent) => void;
  /**
   * The level of its section headings ("Meanings", "Examples"). The title is a field, not a
   * heading, so they follow the heading above the editor. Default 3.
   */
  headingLevel?: 2 | 3 | 4 | undefined;
  /**
   * Which messages show. `all` (default): every one, as for a card that already exists.
   * `touched`: only at a field the learner changed or left, and at a list they changed, so a
   * new, empty card is not all messages before they write anything.
   */
  issues?: 'all' | 'touched' | undefined;
  disabled?: boolean | undefined;
  class?: string | undefined;
}

interface EditorContext {
  /** The message for a field that needs a change, when it shows. */
  issue: (path: string) => string | undefined;
  /** True when a field at or under `path` shows that it needs a change. */
  hasIssue: (path: string) => boolean;
  /** The learner changed or left the field or list at `path`. */
  touch: (path: string) => void;
  disabled: () => boolean;
  /** The level of section headings. */
  level: () => 2 | 3 | 4;
}

const Editor = createContext<EditorContext>();

/**
 * The card view's editable mode (screens.md §6): the same parts in the same order, each field a
 * text field with the microphone, and each list with Add, Move and Remove. Edits are checked as
 * they are typed (domain/edit.ts) and each message shows at its field. A field with a message
 * is marked invalid, so a caller can take the learner to the first one ({@link focusFirstIssue}).
 */
export function CardEditor(props: CardEditorProps) {
  const app = useApp();
  // Checked in the order the fields show, so the first message is the first field to fix.
  const issues = createMemo(() => {
    const check = checkContent(props.card, app.settings().translationLanguages);
    return check.ok ? [] : check.issues;
  });
  // Paths the learner changed or left, by kind: the same path can be in two kinds' cards.
  const [touched, setTouched] = createSignal<ReadonlySet<string>>(new Set());
  const key = (path: string) => `${props.card.kind}:${path}`;
  const under = (path: string, parent: string) => path === parent || path.startsWith(`${parent}.`);
  // A list's message shows once anything in the list was touched.
  const shows = (path: string) =>
    props.issues !== 'touched' || [...touched()].some((done) => under(done, key(path)));
  const shown = createMemo(() => issues().filter((issue) => shows(issue.path)));
  const byPath = createMemo(() => new Map(shown().map((issue) => [issue.path, issue.message])));
  const context: EditorContext = {
    issue: (path) => byPath().get(path),
    hasIssue: (path) => shown().some((issue) => under(issue.path, path)),
    touch: (path) => {
      if (props.issues !== 'touched' || touched().has(key(path))) return;
      setTouched((paths) => new Set([...paths, key(path)]));
    },
    disabled: () => props.disabled ?? false,
    level: () => props.headingLevel ?? 3,
  };
  return (
    <Editor value={context}>
      <div class={[view.card, props.class]}>
        <Switch>
          <Match when={props.card.kind === 'vocab' ? props.card.content : undefined}>
            {(content) => (
              <VocabEditor
                content={content()}
                onChange={(next) => props.onChange({ kind: 'vocab', content: next })}
              />
            )}
          </Match>
          <Match when={props.card.kind === 'grammar' ? props.card.content : undefined}>
            {(content) => (
              <GrammarEditor
                content={content()}
                onChange={(next) => props.onChange({ kind: 'grammar', content: next })}
              />
            )}
          </Match>
          <Match when={props.card.kind === 'question' ? props.card.content : undefined}>
            {(content) => (
              <QuestionEditor
                content={content()}
                onChange={(next) => props.onChange({ kind: 'question', content: next })}
              />
            )}
          </Match>
        </Switch>
      </div>
    </Editor>
  );
}

/**
 * Moves focus to the first field in `root` that needs a change, or to a list's message.
 * Returns false when there is none.
 */
export function focusFirstIssue(root: HTMLElement): boolean {
  const first = root.querySelector<HTMLElement>('[aria-invalid="true"], [data-issue]');
  first?.focus();
  return first !== null;
}

/**
 * Why an edited card cannot be approved or saved yet (screens.md §11): "Fix the card first."
 * and the message of the first field to fix, the one {@link focusFirstIssue} goes to.
 * Undefined when the card passes its checks.
 */
export function fixCardHint(check: ContentCheck | undefined): string | undefined {
  const issue = check?.ok === false ? check.issues[0] : undefined;
  return issue ? `Fix the card first. ${issue.message}` : undefined;
}

interface FieldProps {
  path: string;
  label: string;
  value: string | undefined;
  onChange: (value: string) => void;
  max: number;
  hideLabel?: boolean | undefined;
  multiline?: boolean | undefined;
  rows?: number | undefined;
  description?: string | undefined;
  required?: boolean | undefined;
  class?: string | undefined;
  /** The one language of the field, if it has one (VoiceTextField). */
  hears?: LanguageCode | undefined;
  /** What the field holds, for what is spoken into it. Default: text. */
  writes?: Writing | undefined;
  /** Without a microphone: nobody can speak what it holds. */
  silent?: boolean | undefined;
}

function Field(props: FieldProps) {
  const editor = useContext(Editor);
  return (
    <VoiceTextField
      hears={props.hears}
      writes={props.writes}
      silent={props.silent}
      label={props.label}
      hideLabel={props.hideLabel}
      value={props.value ?? ''}
      onChange={(value) => {
        editor.touch(props.path);
        props.onChange(value);
      }}
      ref={(element) => {
        element.addEventListener('blur', () => editor.touch(props.path));
      }}
      maxLength={props.max}
      multiline={props.multiline}
      rows={props.rows}
      description={props.description}
      required={props.required}
      error={editor.issue(props.path)}
      // Checked as typed: a message read out mid-word would talk over the typing. Done and
      // Approve's hint name the problem.
      announceError={false}
      disabled={editor.disabled()}
      class={props.class}
    />
  );
}

/** A message about a list as a whole, such as "Keep at most 3 languages." */
function ListIssue(props: { path: string }) {
  const editor = useContext(Editor);
  return (
    <Show when={editor.issue(props.path)}>
      {(message) => (
        <p class={styles.issue} tabindex={-1} data-issue>
          {message()}
        </p>
      )}
    </Show>
  );
}

const HEADINGS = { 2: 'h2', 3: 'h3', 4: 'h4' } as const;

/** A titled part of the card, as in CardView. */
function Group(props: { title: string; children: JSX.Element }) {
  const editor = useContext(Editor);
  return (
    <section class={view.section}>
      <Dynamic component={HEADINGS[editor.level()]} class={view.sectionTitle}>
        {props.title}
      </Dynamic>
      {props.children}
    </section>
  );
}

/** A list of sentences or short answers, one field each. */
function SentenceList(props: {
  path: string;
  label: string;
  /** One entry's name, such as "Example": entries are "Example 1", "Example 2"… */
  entry: string;
  addLabel: string;
  items: readonly string[];
  onChange: (items: string[]) => void;
  size: { min: number; max: number };
  max: number;
  hears?: LanguageCode | undefined;
  writes?: Writing | undefined;
}) {
  const editor = useContext(Editor);
  return (
    <>
      <ListEditor
        label={props.label}
        items={props.items}
        onChange={(items) => {
          editor.touch(props.path);
          props.onChange(items);
        }}
        create={() => ''}
        itemLabel={(index) => `${props.entry} ${index + 1}`}
        addLabel={props.addLabel}
        min={props.size.min}
        max={props.size.max}
        disabled={editor.disabled()}
      >
        {(text, index, set) => (
          <Field
            path={`${props.path}.${index()}`}
            label={`${props.entry} ${index() + 1}`}
            hideLabel
            multiline
            rows={1}
            value={text()}
            onChange={set}
            max={props.max}
            hears={props.hears}
            writes={props.writes}
          />
        )}
      </ListEditor>
      <ListIssue path={props.path} />
    </>
  );
}

/**
 * Practice sentences and prompts stay behind a disclosure, as in CardView. It opens by itself
 * while something in it needs a change, so the message is never hidden.
 */
function Practice(props: { path: string; title: string; children: JSX.Element }) {
  const editor = useContext(Editor);
  const [open, setOpen] = createSignal(false);
  return (
    <Disclosure
      title={props.title}
      open={open() || editor.hasIssue(props.path)}
      onOpenChange={setOpen}
    >
      <div class={styles.practice}>{props.children}</div>
    </Disclosure>
  );
}

function Notes(props: { value: string | undefined; onChange: (notes: string) => void }) {
  return (
    <Field
      path="notes"
      label="Notes"
      multiline
      rows={3}
      value={props.value}
      onChange={props.onChange}
      max={MAX.notes}
    />
  );
}

type Sense = VocabContent['senses'][number];
type Gap = VocabContent['gaps'][number];
type Member = VocabContent['family'][number];

function VocabEditor(props: { content: VocabContent; onChange: (content: VocabContent) => void }) {
  const editor = useContext(Editor);
  const languages = useEditLanguages();
  const set = (change: Partial<VocabContent>) => props.onChange({ ...props.content, ...change });
  return (
    <>
      <div class={styles.fields}>
        <Field
          path="term"
          hears="en"
          writes="phrase"
          label="Word or phrase"
          value={props.content.term}
          onChange={(term) => set({ term })}
          max={MAX.term}
          required
        />
        <Field
          path="register"
          hears="en"
          writes="phrase"
          label="Register"
          description="Such as formal or informal. Leave it empty when neutral."
          value={props.content.register}
          onChange={(register) => set({ register })}
          max={MAX.register}
        />
        <div class={styles.pair}>
          <Field
            path="ipa.us"
            silent
            label="American pronunciation"
            class={styles.ipa}
            value={props.content.ipa.us}
            onChange={(us) => set({ ipa: { ...props.content.ipa, us } })}
            max={MAX.ipa}
          />
          <Field
            path="ipa.uk"
            silent
            label="British pronunciation"
            class={styles.ipa}
            value={props.content.ipa.uk}
            onChange={(uk) => set({ ipa: { ...props.content.ipa, uk } })}
            max={MAX.ipa}
          />
        </div>
      </div>

      <Group title="Meanings">
        <ListEditor
          label="Meanings"
          items={props.content.senses}
          onChange={(senses) => {
            editor.touch('senses');
            set({ senses });
          }}
          create={(): Sense => ({ partOfSpeech: '', definition: '', translations: {} })}
          itemLabel={(index) => `Meaning ${index + 1}`}
          addLabel="Add a meaning"
          min={SIZE.senses.min}
          max={SIZE.senses.max}
          disabled={editor.disabled()}
        >
          {(sense, index, setSense) => {
            const path = () => `senses.${index()}`;
            const translate = (code: string, change: { text?: string; note?: string }) => {
              const current = sense().translations[code] ?? { text: '' };
              setSense({
                ...sense(),
                translations: { ...sense().translations, [code]: { ...current, ...change } },
              });
            };
            return (
              <>
                <Field
                  path={`${path()}.partOfSpeech`}
                  hears="en"
                  writes="phrase"
                  label="Part of speech"
                  value={sense().partOfSpeech}
                  onChange={(partOfSpeech) => setSense({ ...sense(), partOfSpeech })}
                  max={MAX.partOfSpeech}
                  required
                />
                <Field
                  path={`${path()}.definition`}
                  hears="en"
                  label="Meaning in simple English"
                  multiline
                  rows={2}
                  value={sense().definition}
                  onChange={(definition) => setSense({ ...sense(), definition })}
                  max={MAX.definition}
                  required
                />
                <For each={languages(Object.keys(sense().translations))}>
                  {(code) => (
                    <div class={styles.language}>
                      <Field
                        path={`${path()}.translations.${code}.text`}
                        hears={code}
                        writes="phrase"
                        label={languageName(code)}
                        value={sense().translations[code]?.text}
                        onChange={(text) => translate(code, { text })}
                        max={MAX.equivalent}
                      />
                      <Field
                        path={`${path()}.translations.${code}.note`}
                        label={`${languageName(code)} note`}
                        description="Where the meaning or use differs, in one line."
                        multiline
                        rows={1}
                        value={sense().translations[code]?.note}
                        onChange={(note) => translate(code, { note })}
                        max={MAX.equivalentNote}
                      />
                    </div>
                  )}
                </For>
                <ListIssue path={`${path()}.translations`} />
              </>
            );
          }}
        </ListEditor>
        <ListIssue path="senses" />
      </Group>

      <Group title="Examples">
        <SentenceList
          path="examples"
          hears="en"
          label="Examples"
          entry="Example"
          addLabel="Add an example"
          items={props.content.examples}
          onChange={(examples) => set({ examples })}
          size={SIZE.examples}
          max={MAX.sentence}
        />
      </Group>

      <Group title="Word family">
        <ListEditor
          label="Word family"
          items={props.content.family}
          onChange={(family) => {
            editor.touch('family');
            set({ family });
          }}
          create={(): Member => ({ term: '' })}
          itemLabel={(index) => `Related word ${index + 1}`}
          addLabel="Add a related word"
          min={SIZE.family.min}
          max={SIZE.family.max}
          disabled={editor.disabled()}
        >
          {(member, index, setMember) => (
            <>
              <Field
                path={`family.${index()}.term`}
                hears="en"
                writes="phrase"
                label="Word or phrase"
                value={member().term}
                onChange={(term) => setMember({ ...member(), term })}
                max={MAX.term}
              />
              <Field
                path={`family.${index()}.note`}
                label="Note"
                multiline
                rows={1}
                value={member().note}
                onChange={(note) => setMember({ ...member(), note })}
                max={MAX.relatedNote}
              />
            </>
          )}
        </ListEditor>
        <ListIssue path="family" />
      </Group>

      <Group title="Typical mistakes">
        <SentenceList
          path="mistakes"
          label="Typical mistakes"
          entry="Mistake"
          addLabel="Add a mistake"
          items={props.content.mistakes}
          onChange={(mistakes) => set({ mistakes })}
          size={SIZE.mistakes}
          max={MAX.sentence}
        />
      </Group>

      <Practice path="gaps" title={`Practice sentences (${props.content.gaps.length})`}>
        <ListEditor
          label="Practice sentences"
          items={props.content.gaps}
          onChange={(gaps) => {
            editor.touch('gaps');
            set({ gaps });
          }}
          create={(): Gap => ({ sentence: '', answer: '', alternatives: [] })}
          itemLabel={(index) => `Practice sentence ${index + 1}`}
          addLabel="Add a practice sentence"
          min={SIZE.gaps.min}
          max={SIZE.gaps.max}
          disabled={editor.disabled()}
        >
          {(gap, index, setGap) => (
            <>
              <Field
                path={`gaps.${index()}.sentence`}
                hears="en"
                label="Sentence"
                description="Write ___ where the answer goes."
                multiline
                rows={1}
                value={gap().sentence}
                onChange={(sentence) => setGap({ ...gap(), sentence })}
                max={MAX.sentence}
                required
              />
              <Field
                path={`gaps.${index()}.answer`}
                hears="en"
                writes="phrase"
                label="Answer"
                value={gap().answer}
                onChange={(answer) => setGap({ ...gap(), answer })}
                max={MAX.gapAnswer}
                required
              />
              <div class={styles.sublist}>
                <p class={styles.sublabel} aria-hidden="true">
                  Other accepted answers
                </p>
                <SentenceList
                  path={`gaps.${index()}.alternatives`}
                  hears="en"
                  writes="phrase"
                  label="Other accepted answers"
                  entry="Other answer"
                  addLabel="Add another answer"
                  items={gap().alternatives}
                  onChange={(alternatives) => setGap({ ...gap(), alternatives })}
                  size={SIZE.alternatives}
                  max={MAX.gapAnswer}
                />
              </div>
            </>
          )}
        </ListEditor>
        <ListIssue path="gaps" />
      </Practice>

      <Notes value={props.content.notes} onChange={(notes) => set({ notes })} />
    </>
  );
}

type Prompt = GrammarContent['prompts'][number];

function GrammarEditor(props: {
  content: GrammarContent;
  onChange: (content: GrammarContent) => void;
}) {
  const editor = useContext(Editor);
  const languages = useEditLanguages();
  const set = (change: Partial<GrammarContent>) => props.onChange({ ...props.content, ...change });
  return (
    <>
      <div class={styles.fields}>
        <Field
          path="title"
          hears="en"
          writes="name"
          label="Title"
          value={props.content.title}
          onChange={(title) => set({ title })}
          max={MAX.title}
          required
        />
        <Field
          path="rule"
          label="Rule"
          multiline
          rows={3}
          value={props.content.rule}
          onChange={(rule) => set({ rule })}
          max={MAX.rule}
          required
        />
        <Field
          path="pattern"
          hears="en"
          writes="phrase"
          label="Pattern"
          value={props.content.pattern}
          onChange={(pattern) => set({ pattern })}
          max={MAX.pattern}
          required
        />
      </div>

      <Group title="Examples">
        <SentenceList
          path="examples"
          hears="en"
          label="Examples"
          entry="Example"
          addLabel="Add an example"
          items={props.content.examples}
          onChange={(examples) => set({ examples })}
          size={SIZE.examples}
          max={MAX.sentence}
        />
      </Group>

      <Group title="Typical mistakes">
        <SentenceList
          path="mistakes"
          label="Typical mistakes"
          entry="Mistake"
          addLabel="Add a mistake"
          items={props.content.mistakes}
          onChange={(mistakes) => set({ mistakes })}
          size={SIZE.mistakes}
          max={MAX.sentence}
        />
      </Group>

      <Group title="In your languages">
        <For each={languages(Object.keys(props.content.translations))}>
          {(code) => (
            <Field
              path={`translations.${code}`}
              hears={code}
              label={languageName(code)}
              multiline
              rows={1}
              value={props.content.translations[code]}
              onChange={(text) =>
                set({ translations: { ...props.content.translations, [code]: text } })
              }
              max={MAX.grammarTranslation}
            />
          )}
        </For>
        <ListIssue path="translations" />
      </Group>

      <Practice path="prompts" title={`Practice prompts (${props.content.prompts.length})`}>
        <ListEditor
          label="Practice prompts"
          items={props.content.prompts}
          onChange={(prompts) => {
            editor.touch('prompts');
            set({ prompts });
          }}
          create={(): Prompt => ({ prompt: '', answer: '', explanation: '' })}
          itemLabel={(index) => `Practice prompt ${index + 1}`}
          addLabel="Add a practice prompt"
          min={SIZE.prompts.min}
          max={SIZE.prompts.max}
          disabled={editor.disabled()}
        >
          {(prompt, index, setPrompt) => (
            <>
              <Field
                path={`prompts.${index()}.prompt`}
                hears="en"
                label="Prompt"
                multiline
                rows={1}
                value={prompt().prompt}
                onChange={(text) => setPrompt({ ...prompt(), prompt: text })}
                max={MAX.prompt}
                required
              />
              <Field
                path={`prompts.${index()}.answer`}
                hears="en"
                label="Answer"
                multiline
                rows={1}
                value={prompt().answer}
                onChange={(answer) => setPrompt({ ...prompt(), answer })}
                max={MAX.promptAnswer}
                required
              />
              <Field
                path={`prompts.${index()}.explanation`}
                label="Why it is right"
                multiline
                rows={1}
                value={prompt().explanation}
                onChange={(explanation) => setPrompt({ ...prompt(), explanation })}
                max={MAX.explanation}
                required
              />
            </>
          )}
        </ListEditor>
        <ListIssue path="prompts" />
      </Practice>

      <Notes value={props.content.notes} onChange={(notes) => set({ notes })} />
    </>
  );
}

function QuestionEditor(props: {
  content: QuestionContent;
  onChange: (content: QuestionContent) => void;
}) {
  const editor = useContext(Editor);
  const set = (change: Partial<QuestionContent>) => props.onChange({ ...props.content, ...change });
  const example = () => props.content.example ?? { text: '', code: false };
  return (
    <>
      <div class={styles.fields}>
        <Field
          path="question"
          label="Question"
          multiline
          rows={2}
          value={props.content.question}
          onChange={(question) => set({ question })}
          max={MAX.question}
          required
        />
        <Field
          path="summary"
          label="Short answer"
          multiline
          rows={2}
          value={props.content.summary}
          onChange={(summary) => set({ summary })}
          max={MAX.summary}
          required
        />
      </div>

      <Group title="Key points">
        <SentenceList
          path="keyPoints"
          label="Key points"
          entry="Key point"
          addLabel="Add a key point"
          items={props.content.keyPoints}
          onChange={(keyPoints) => set({ keyPoints })}
          size={SIZE.keyPoints}
          max={MAX.keyPoint}
        />
      </Group>

      <Group title="Example">
        <Field
          path="example.text"
          label="Example"
          hideLabel
          multiline
          rows={4}
          class={example().code ? styles.code : undefined}
          value={example().text}
          onChange={(text) => set({ example: { ...example(), text } })}
          max={MAX.example}
        />
        <Toggle
          label="Show as code"
          description="Keeps spaces and line breaks, in a fixed-width font."
          checked={example().code}
          onChange={(code) => set({ example: { ...example(), code } })}
          disabled={editor.disabled()}
        />
      </Group>

      <Notes value={props.content.notes} onChange={(notes) => set({ notes })} />
    </>
  );
}
