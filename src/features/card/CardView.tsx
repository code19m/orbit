import { Dynamic, type JSX } from '@solidjs/web';
import { For, Match, Show, Switch } from 'solid-js';
import {
  GAP,
  type Gap,
  type GrammarContent,
  type PracticePrompt,
  type QuestionContent,
  type VocabContent,
} from '~/domain/content';
import type { ItemKind } from '~/domain/model';
import { Disclosure } from '~/ui';
import styles from './CardView.module.css';
import { languageName, useLanguageOrder } from './languages';
import { Pronunciation } from './Pronunciation';

/** The parts of a word or phrase card, as {@link CardView} shows them, top to bottom. */
export type VocabPart =
  | 'term'
  | 'pronunciation'
  | 'register'
  | 'definitions'
  | 'translations'
  | 'examples'
  | 'family'
  | 'mistakes'
  | 'gaps'
  | 'notes';

export type GrammarPart =
  | 'title'
  | 'rule'
  | 'pattern'
  | 'examples'
  | 'mistakes'
  | 'translations'
  | 'prompts'
  | 'notes';

export type QuestionPart = 'question' | 'summary' | 'keyPoints' | 'example' | 'notes';

type HeadingLevel = 2 | 3 | 4;

/** A member of a word's family: a related word or set phrase. */
export interface FamilyMember {
  term: string;
  note?: string | undefined;
}

/**
 * Content by kind, and the parts to show: every part when `parts` is left out. The card's
 * heading is its first part (the term, the title or the question). A card shown without it,
 * as Recall shows a word before the answer, has no heading of its own, because a hidden
 * heading would read out the answer: the screen puts its own heading above the card.
 */
export type CardViewProps = (
  | { kind: 'vocab'; content: VocabContent; parts?: readonly VocabPart[] | undefined }
  | { kind: 'grammar'; content: GrammarContent; parts?: readonly GrammarPart[] | undefined }
  | { kind: 'question'; content: QuestionContent; parts?: readonly QuestionPart[] | undefined }
) & {
  /** The level of the card's title. Its sections use the next level. Default 2. */
  headingLevel?: 2 | 3 | undefined;
  /**
   * Parts to highlight as changed, by path, as `changedParts` in domain/edit.ts names them:
   * "term", "examples.2". Screen readers hear "Changed" before each.
   */
  changed?: ReadonlySet<string> | undefined;
  /** A control at the end of each word family member, such as the Inbox's "Learn this too". */
  familyAction?: ((member: FamilyMember) => JSX.Element) | undefined;
  /** One line under the word family, about `familyAction`. */
  familyHint?: string | undefined;
  class?: string | undefined;
};

/** What each kind is called in the interface (screens.md §5, Capture). */
export const KIND_LABELS: Readonly<Record<ItemKind, string>> = {
  vocab: 'Word or phrase',
  grammar: 'Grammar',
  question: 'Question',
};

/**
 * A card's content, laid out the way the learner reads it (screens.md §6, the draft). The
 * Inbox shows every part; practice shows some parts before the answer and the rest after it.
 * It reads nothing itself except what speaking a word needs, and the learner's language order.
 */
export function CardView(props: CardViewProps) {
  const shows = (part: string) =>
    props.parts === undefined || (props.parts as readonly string[]).includes(part);
  const changed = (path: string) => props.changed?.has(path) ?? false;
  const level = (): HeadingLevel => props.headingLevel ?? 2;
  return (
    <article class={[styles.card, props.class]}>
      <Switch>
        <Match when={props.kind === 'vocab' ? props.content : undefined}>
          {(content) => (
            <Vocab
              content={content()}
              shows={shows}
              changed={changed}
              level={level()}
              familyAction={props.familyAction}
              familyHint={props.familyHint}
            />
          )}
        </Match>
        <Match when={props.kind === 'grammar' ? props.content : undefined}>
          {(content) => (
            <Grammar content={content()} shows={shows} changed={changed} level={level()} />
          )}
        </Match>
        <Match when={props.kind === 'question' ? props.content : undefined}>
          {(content) => (
            <Question content={content()} shows={shows} changed={changed} level={level()} />
          )}
        </Match>
      </Switch>
    </article>
  );
}

interface KindProps<T> {
  content: T;
  shows: (part: string) => boolean;
  /** True for a part to highlight as changed. */
  changed: (path: string) => boolean;
  level: HeadingLevel;
}

/**
 * Before a changed part: screen readers hear what the highlight shows. The space stays outside
 * the hidden text, so the word is not run into the part's first word.
 */
function Changed(props: { when: boolean }) {
  return (
    <Show when={props.when}>
      <span class="visually-hidden">Changed:</span>{' '}
    </Show>
  );
}

const HEADINGS = { 2: 'h2', 3: 'h3', 4: 'h4', 5: 'h5' } as const;

function Heading(props: {
  level: keyof typeof HEADINGS;
  class: JSX.ClassValue;
  children: JSX.Element;
}) {
  return (
    <Dynamic component={HEADINGS[props.level]} class={props.class}>
      {props.children}
    </Dynamic>
  );
}

/** A titled part of the card, such as "Examples". */
function Section(props: {
  title: string;
  level: HeadingLevel;
  changed?: boolean | undefined;
  children: JSX.Element;
}) {
  return (
    <section class={[styles.section, props.changed && styles.changed]}>
      <Heading level={(props.level + 1) as keyof typeof HEADINGS} class={styles.sectionTitle}>
        <Changed when={props.changed ?? false} />
        {props.title}
      </Heading>
      {props.children}
    </section>
  );
}

/** Plain sentences as a list, or nothing when there are none. `path` names the list. */
function Sentences(props: {
  title: string;
  items: readonly string[];
  path: string;
  changed: (path: string) => boolean;
  level: HeadingLevel;
}) {
  return (
    <Show when={props.items.length > 0}>
      <Section title={props.title} level={props.level}>
        <ul class={styles.list}>
          <For each={props.items}>
            {(text, index) => {
              const changed = () => props.changed(`${props.path}.${index()}`);
              return (
                <li class={[styles.listItem, changed() && styles.changed]}>
                  <span>
                    <Changed when={changed()} />
                    {text}
                  </span>
                </li>
              );
            }}
          </For>
        </ul>
      </Section>
    </Show>
  );
}

function Notes(props: { notes: string | undefined; changed: boolean; level: HeadingLevel }) {
  return (
    <Show when={props.notes}>
      {(notes) => (
        <Section title="Notes" level={props.level} changed={props.changed}>
          <p class={styles.notes}>{notes()}</p>
        </Section>
      )}
    </Show>
  );
}

/** Values keyed by language code, in the learner's order, with each language's name. */
function useOrdered() {
  const order = useLanguageOrder();
  return <T,>(byLanguage: Readonly<Record<string, T>>) =>
    order(Object.keys(byLanguage)).flatMap((code) => {
      const value = byLanguage[code];
      return value === undefined ? [] : [{ code, name: languageName(code), value }];
    });
}

function Vocab(
  props: KindProps<VocabContent> & {
    familyAction: ((member: FamilyMember) => JSX.Element) | undefined;
    familyHint: string | undefined;
  },
) {
  const ordered = useOrdered();
  const numbered = () => props.content.senses.length > 1;
  const showsHead = () =>
    props.shows('term') || props.shows('register') || props.shows('pronunciation');
  const showsSenses = () => props.shows('definitions') || props.shows('translations');
  return (
    <>
      <Show when={showsHead()}>
        <header class={styles.head}>
          <div class={styles.titleRow}>
            <Show when={props.shows('term')}>
              <Heading
                level={props.level}
                class={[styles.term, props.changed('term') && styles.changed]}
              >
                <Changed when={props.changed('term')} />
                {props.content.term}
              </Heading>
            </Show>
            <Show when={props.shows('register') && props.content.register}>
              {(register) => (
                <span class={[styles.register, props.changed('register') && styles.changed]}>
                  <Changed when={props.changed('register')} />
                  {register()}
                </span>
              )}
            </Show>
          </div>
          <Show when={props.shows('pronunciation')}>
            <Pronunciation
              term={props.content.term}
              ipa={props.content.ipa}
              changed={props.changed('ipa')}
            />
          </Show>
        </header>
      </Show>

      <Show when={showsSenses()}>
        <ol class={styles.senses}>
          <For each={props.content.senses}>
            {(sense, index) => (
              <li
                class={[
                  styles.sense,
                  numbered() && styles.numbered,
                  props.changed(`senses.${index()}`) && styles.changed,
                ]}
              >
                <Show when={numbered()}>
                  <span class={styles.senseNumber} aria-hidden="true">
                    {index() + 1}
                  </span>
                </Show>
                <div class={styles.senseBody}>
                  <p class={styles.partOfSpeech}>
                    <Changed when={props.changed(`senses.${index()}`)} />
                    {sense.partOfSpeech}
                  </p>
                  <Show when={props.shows('definitions')}>
                    <p class={styles.definition}>{sense.definition}</p>
                  </Show>
                  <Show when={props.shows('translations')}>
                    <Translations
                      entries={ordered(sense.translations).map((entry) => ({
                        ...entry,
                        text: entry.value.text,
                        note: entry.value.note,
                      }))}
                    />
                  </Show>
                </div>
              </li>
            )}
          </For>
        </ol>
      </Show>

      <Show when={props.shows('examples')}>
        <Sentences
          title="Examples"
          items={props.content.examples}
          path="examples"
          changed={props.changed}
          level={props.level}
        />
      </Show>

      <Show when={props.shows('family') && props.content.family.length > 0}>
        <Section title="Word family" level={props.level}>
          <ul class={styles.family}>
            <For each={props.content.family}>
              {(member, index) => (
                <li
                  class={[
                    styles.familyMember,
                    props.changed(`family.${index()}`) && styles.changed,
                  ]}
                >
                  <span class={styles.familyText}>
                    <span class={styles.familyTerm}>
                      <Changed when={props.changed(`family.${index()}`)} />
                      {member.term}
                    </span>
                    <Show when={member.note}>
                      {(note) => <span class={styles.familyNote}>{note()}</span>}
                    </Show>
                  </span>
                  <Show when={props.familyAction}>{(action) => action()(member)}</Show>
                </li>
              )}
            </For>
          </ul>
          <Show when={props.familyHint}>{(hint) => <p class={styles.familyHint}>{hint()}</p>}</Show>
        </Section>
      </Show>

      <Show when={props.shows('mistakes')}>
        <Sentences
          title="Typical mistakes"
          items={props.content.mistakes}
          path="mistakes"
          changed={props.changed}
          level={props.level}
        />
      </Show>

      <Show when={props.shows('gaps')}>
        <Disclosure
          class={props.changed('gaps') ? styles.changed : undefined}
          title={
            <>
              <Changed when={props.changed('gaps')} />
              Practice sentences {props.content.gaps.length}
            </>
          }
        >
          <ul class={styles.practice}>
            <For each={props.content.gaps}>{(gap) => <GapSentence gap={gap} />}</For>
          </ul>
        </Disclosure>
      </Show>

      <Show when={props.shows('notes')}>
        <Notes notes={props.content.notes} changed={props.changed('notes')} level={props.level} />
      </Show>
    </>
  );
}

interface TranslationEntry {
  code: string;
  name: string;
  text: string;
  note?: string | undefined;
}

/** Each language's equivalent, with a note on where it differs. */
function Translations(props: { entries: readonly TranslationEntry[] }) {
  return (
    <Show when={props.entries.length > 0}>
      <dl class={styles.translations}>
        <For each={props.entries}>
          {(entry) => (
            <div class={styles.translation}>
              <dt class={styles.language}>{entry.name}</dt>
              <dd class={styles.equivalent}>
                <span lang={entry.code} class={styles.equivalentText}>
                  {entry.text}
                </span>
                <Show when={entry.note}>
                  {(note) => <span class={styles.equivalentNote}>{note()}</span>}
                </Show>
              </dd>
            </div>
          )}
        </For>
      </dl>
    </Show>
  );
}

/** A fill-the-gap sentence with its blank drawn as a line, and the accepted answers. */
function GapSentence(props: { gap: Gap }) {
  const parts = () => props.gap.sentence.split(GAP);
  const answers = () => [props.gap.answer, ...props.gap.alternatives].join(', ');
  return (
    <li class={styles.practiceItem}>
      <p>
        {parts()[0]}
        <span class={styles.blank}>
          <span class="visually-hidden">blank</span>
        </span>
        {parts()[1]}
      </p>
      <p class={styles.answer}>Answer: {answers()}</p>
    </li>
  );
}

function Grammar(props: KindProps<GrammarContent>) {
  const ordered = useOrdered();
  return (
    <>
      <Show when={props.shows('title')}>
        <Heading
          level={props.level}
          class={[styles.title, props.changed('title') && styles.changed]}
        >
          <Changed when={props.changed('title')} />
          {props.content.title}
        </Heading>
      </Show>
      <Show when={props.shows('rule')}>
        <p class={[styles.lead, props.changed('rule') && styles.changed]}>
          <Changed when={props.changed('rule')} />
          {props.content.rule}
        </p>
      </Show>
      <Show when={props.shows('pattern')}>
        <Section title="Pattern" level={props.level} changed={props.changed('pattern')}>
          <p class={styles.pattern}>{props.content.pattern}</p>
        </Section>
      </Show>
      <Show when={props.shows('examples')}>
        <Sentences
          title="Examples"
          items={props.content.examples}
          path="examples"
          changed={props.changed}
          level={props.level}
        />
      </Show>
      <Show when={props.shows('mistakes')}>
        <Sentences
          title="Typical mistakes"
          items={props.content.mistakes}
          path="mistakes"
          changed={props.changed}
          level={props.level}
        />
      </Show>
      <Show when={props.shows('translations') && ordered(props.content.translations).length > 0}>
        <Section
          title="In your languages"
          level={props.level}
          changed={props.changed('translations')}
        >
          <Translations
            entries={ordered(props.content.translations).map((entry) => ({
              ...entry,
              text: entry.value,
            }))}
          />
        </Section>
      </Show>
      <Show when={props.shows('prompts')}>
        <Disclosure
          class={props.changed('prompts') ? styles.changed : undefined}
          title={
            <>
              <Changed when={props.changed('prompts')} />
              Practice prompts {props.content.prompts.length}
            </>
          }
        >
          <ul class={styles.practice}>
            <For each={props.content.prompts}>{(prompt) => <PromptItem prompt={prompt} />}</For>
          </ul>
        </Disclosure>
      </Show>
      <Show when={props.shows('notes')}>
        <Notes notes={props.content.notes} changed={props.changed('notes')} level={props.level} />
      </Show>
    </>
  );
}

function PromptItem(props: { prompt: PracticePrompt }) {
  return (
    <li class={styles.practiceItem}>
      <p>{props.prompt.prompt}</p>
      <p class={styles.answer}>Answer: {props.prompt.answer}</p>
      <p class={styles.explanation}>{props.prompt.explanation}</p>
    </li>
  );
}

function Question(props: KindProps<QuestionContent>) {
  return (
    <>
      <Show when={props.shows('question')}>
        <Heading
          level={props.level}
          class={[styles.question, props.changed('question') && styles.changed]}
        >
          <Changed when={props.changed('question')} />
          {props.content.question}
        </Heading>
      </Show>
      <Show when={props.shows('summary')}>
        <p class={[styles.lead, props.changed('summary') && styles.changed]}>
          <Changed when={props.changed('summary')} />
          {props.content.summary}
        </p>
      </Show>
      <Show when={props.shows('keyPoints')}>
        <Section title="Key points" level={props.level}>
          <ol class={styles.points}>
            <For each={props.content.keyPoints}>
              {(point, index) => {
                const changed = () => props.changed(`keyPoints.${index()}`);
                return (
                  <li class={[styles.point, changed() && styles.changed]}>
                    <Changed when={changed()} />
                    {point}
                  </li>
                );
              }}
            </For>
          </ol>
        </Section>
      </Show>
      <Show when={props.shows('example') && props.content.example}>
        {(example) => (
          <Section title="Example" level={props.level} changed={props.changed('example')}>
            <Show when={example().code} fallback={<p class={styles.example}>{example().text}</p>}>
              {/* Long lines scroll inside the block; it takes focus so the keyboard can scroll,
                  and a name so a screen reader says what took focus. */}
              {/* biome-ignore lint/a11y/noNoninteractiveTabindex lint/a11y/useSemanticElements: a scrolling region must be reachable by keyboard (WCAG 2.1.1); it stays a pre for its whitespace. */}
              <pre class={styles.code} tabindex={0} role="region" aria-label="Code example">
                <code>{example().text}</code>
              </pre>
            </Show>
          </Section>
        )}
      </Show>
      <Show when={props.shows('notes')}>
        <Notes notes={props.content.notes} changed={props.changed('notes')} level={props.level} />
      </Show>
    </>
  );
}
