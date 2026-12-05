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
import { useApp } from '~/features/context';
import { Disclosure } from '~/ui';
import styles from './CardView.module.css';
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
  const level = (): HeadingLevel => props.headingLevel ?? 2;
  return (
    <article class={[styles.card, props.class]}>
      <Switch>
        <Match when={props.kind === 'vocab' ? props.content : undefined}>
          {(content) => <Vocab content={content()} shows={shows} level={level()} />}
        </Match>
        <Match when={props.kind === 'grammar' ? props.content : undefined}>
          {(content) => <Grammar content={content()} shows={shows} level={level()} />}
        </Match>
        <Match when={props.kind === 'question' ? props.content : undefined}>
          {(content) => <Question content={content()} shows={shows} level={level()} />}
        </Match>
      </Switch>
    </article>
  );
}

interface KindProps<T> {
  content: T;
  shows: (part: string) => boolean;
  level: HeadingLevel;
}

const HEADINGS = { 2: 'h2', 3: 'h3', 4: 'h4', 5: 'h5' } as const;

function Heading(props: {
  level: keyof typeof HEADINGS;
  class: string | undefined;
  children: JSX.Element;
}) {
  return (
    <Dynamic component={HEADINGS[props.level]} class={props.class}>
      {props.children}
    </Dynamic>
  );
}

/** A titled part of the card, such as "Examples". */
function Section(props: { title: string; level: HeadingLevel; children: JSX.Element }) {
  return (
    <section class={styles.section}>
      <Heading level={(props.level + 1) as keyof typeof HEADINGS} class={styles.sectionTitle}>
        {props.title}
      </Heading>
      {props.children}
    </section>
  );
}

/** Plain sentences as a list, or nothing when there are none. */
function Sentences(props: { title: string; items: readonly string[]; level: HeadingLevel }) {
  return (
    <Show when={props.items.length > 0}>
      <Section title={props.title} level={props.level}>
        <ul class={styles.list}>
          <For each={props.items}>{(text) => <li class={styles.listItem}>{text}</li>}</For>
        </ul>
      </Section>
    </Show>
  );
}

function Notes(props: { notes: string | undefined; level: HeadingLevel }) {
  return (
    <Show when={props.notes}>
      {(notes) => (
        <Section title="Notes" level={props.level}>
          <p class={styles.notes}>{notes()}</p>
        </Section>
      )}
    </Show>
  );
}

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

/**
 * Values keyed by language code, in the learner's order (Settings, first language first),
 * then any other stored language. A card keeps the languages it was drafted with.
 */
function useLanguageOrder() {
  const app = useApp();
  return <T,>(byLanguage: Readonly<Record<string, T>>) => {
    const order = app.settings().translationLanguages;
    const codes = Object.keys(byLanguage);
    const ranked = [
      ...order.filter((code) => codes.includes(code)),
      ...codes.filter((code) => !order.includes(code)),
    ];
    return ranked.flatMap((code) => {
      const value = byLanguage[code];
      return value === undefined ? [] : [{ code, name: languageNames.of(code) ?? code, value }];
    });
  };
}

function Vocab(props: KindProps<VocabContent>) {
  const ordered = useLanguageOrder();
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
              <Heading level={props.level} class={styles.term}>
                {props.content.term}
              </Heading>
            </Show>
            <Show when={props.shows('register') && props.content.register}>
              {(register) => <span class={styles.register}>{register()}</span>}
            </Show>
          </div>
          <Show when={props.shows('pronunciation')}>
            <Pronunciation term={props.content.term} ipa={props.content.ipa} />
          </Show>
        </header>
      </Show>

      <Show when={showsSenses()}>
        <ol class={styles.senses}>
          <For each={props.content.senses}>
            {(sense, index) => (
              <li class={[styles.sense, numbered() && styles.numbered]}>
                <Show when={numbered()}>
                  <span class={styles.senseNumber} aria-hidden="true">
                    {index() + 1}
                  </span>
                </Show>
                <div class={styles.senseBody}>
                  <p class={styles.partOfSpeech}>{sense.partOfSpeech}</p>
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
        <Sentences title="Examples" items={props.content.examples} level={props.level} />
      </Show>

      <Show when={props.shows('family') && props.content.family.length > 0}>
        <Section title="Word family" level={props.level}>
          <ul class={styles.family}>
            <For each={props.content.family}>
              {(member) => (
                <li class={styles.familyMember}>
                  <span class={styles.familyTerm}>{member.term}</span>
                  <Show when={member.note}>
                    {(note) => <span class={styles.familyNote}>{note()}</span>}
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </Section>
      </Show>

      <Show when={props.shows('mistakes')}>
        <Sentences title="Typical mistakes" items={props.content.mistakes} level={props.level} />
      </Show>

      <Show when={props.shows('gaps')}>
        <Disclosure title={`Practice sentences ${props.content.gaps.length}`}>
          <ul class={styles.practice}>
            <For each={props.content.gaps}>{(gap) => <GapSentence gap={gap} />}</For>
          </ul>
        </Disclosure>
      </Show>

      <Show when={props.shows('notes')}>
        <Notes notes={props.content.notes} level={props.level} />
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
  const ordered = useLanguageOrder();
  return (
    <>
      <Show when={props.shows('title')}>
        <Heading level={props.level} class={styles.title}>
          {props.content.title}
        </Heading>
      </Show>
      <Show when={props.shows('rule')}>
        <p class={styles.lead}>{props.content.rule}</p>
      </Show>
      <Show when={props.shows('pattern')}>
        <Section title="Pattern" level={props.level}>
          <p class={styles.pattern}>{props.content.pattern}</p>
        </Section>
      </Show>
      <Show when={props.shows('examples')}>
        <Sentences title="Examples" items={props.content.examples} level={props.level} />
      </Show>
      <Show when={props.shows('mistakes')}>
        <Sentences title="Typical mistakes" items={props.content.mistakes} level={props.level} />
      </Show>
      <Show when={props.shows('translations') && ordered(props.content.translations).length > 0}>
        <Section title="In your languages" level={props.level}>
          <Translations
            entries={ordered(props.content.translations).map((entry) => ({
              ...entry,
              text: entry.value,
            }))}
          />
        </Section>
      </Show>
      <Show when={props.shows('prompts')}>
        <Disclosure title={`Practice prompts ${props.content.prompts.length}`}>
          <ul class={styles.practice}>
            <For each={props.content.prompts}>{(prompt) => <PromptItem prompt={prompt} />}</For>
          </ul>
        </Disclosure>
      </Show>
      <Show when={props.shows('notes')}>
        <Notes notes={props.content.notes} level={props.level} />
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
        <Heading level={props.level} class={styles.question}>
          {props.content.question}
        </Heading>
      </Show>
      <Show when={props.shows('summary')}>
        <p class={styles.lead}>{props.content.summary}</p>
      </Show>
      <Show when={props.shows('keyPoints')}>
        <Section title="Key points" level={props.level}>
          <ol class={styles.points}>
            <For each={props.content.keyPoints}>
              {(point) => <li class={styles.point}>{point}</li>}
            </For>
          </ol>
        </Section>
      </Show>
      <Show when={props.shows('example') && props.content.example}>
        {(example) => (
          <Section title="Example" level={props.level}>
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
        <Notes notes={props.content.notes} level={props.level} />
      </Show>
    </>
  );
}
