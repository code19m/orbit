import {
  GAP,
  type GrammarContent,
  hasOneGap,
  LIST_LIMITS,
  markGap,
  type QuestionContent,
  TEXT_LIMITS,
  type VocabContent,
} from './content';
import { type ItemKind, LIMITS } from './model';

/**
 * The learner's edits to a card (screens.md §6, the draft). They are checked as they are
 * typed: each field that needs a change gets a plain message, and the card is tidied for
 * approval. A row the learner left blank, such as an example added and never written, is left
 * out instead of being an error. A card that passes here also passes the content schemas
 * (content.ts) without losing anything, so approval stores exactly what the learner saw.
 * Fields are checked in the order the editor shows them, so the first message is the first
 * field to fix on screen.
 */

/** Card content with its kind. */
export type CardContent =
  | { kind: 'vocab'; content: VocabContent }
  | { kind: 'grammar'; content: GrammarContent }
  | { kind: 'question'; content: QuestionContent };

/**
 * Something to change before the card can be approved, at the field it is about. List
 * positions and language codes are part of the path: "senses.0.translations.uz.text".
 */
export interface ContentIssue {
  path: string;
  message: string;
}

export type ContentCheck =
  | { ok: true; card: CardContent }
  | { ok: false; issues: readonly ContentIssue[] };

const MAX = TEXT_LIMITS;
const SIZE = LIST_LIMITS;

const isBlank = (text: string | undefined) => (text ?? '').trim() === '';

interface ListRule<R, U> {
  size: { min: number; max: number };
  /** The entries in the plural, for "Keep at most 8 examples." */
  name: string;
  /** For a list that needs a row: said at the first row when none is filled in. */
  few?: string;
  /** The first row's field that gets `few`, after the row's path; none for a list of text. */
  field?: string;
  blank: (row: R) => boolean;
  check: (row: R, path: string) => U;
}

/** Collects the issues of one card while it builds the tidied card. */
class Checker {
  readonly issues: ContentIssue[] = [];

  /** The learner's languages, in their order: languages are checked in this order. */
  constructor(private readonly order: readonly string[]) {}

  private add(path: string, message: string): void {
    this.issues.push({ path, message });
  }

  /** Text, trimmed and checked for length: known not to be blank, or allowed to be empty. */
  text(path: string, value: string, max: number): string {
    const text = value.trim();
    if (text.length > max) this.add(path, `Use at most ${max} characters.`);
    return text;
  }

  /** Text that must be filled in. */
  required(path: string, value: string, max: number, empty: string): string {
    if (isBlank(value)) this.add(path, empty);
    return this.text(path, value, max);
  }

  /** Text that may be left empty, which leaves it out. */
  optional(path: string, value: string | undefined, max: number): string | undefined {
    return isBlank(value) ? undefined : this.text(path, value as string, max);
  }

  /** A gap sentence: one gap, written as one marker. */
  gap(path: string, value: string): string {
    const sentence = markGap(value);
    if (isBlank(sentence)) this.add(path, 'Write the sentence.');
    else if (!hasOneGap(sentence)) this.add(path, `Write ${GAP} once, where the answer goes.`);
    return this.text(path, sentence, MAX.sentence);
  }

  /** The rows of a list that are filled in. */
  rows<R, U>(path: string, rows: readonly R[], rule: ListRule<R, U>): U[] {
    const kept = rows.flatMap((row, index) =>
      rule.blank(row) ? [] : [rule.check(row, `${path}.${index}`)],
    );
    if (rule.few !== undefined && kept.length < rule.size.min) {
      this.add(rows.length > 0 ? `${path}.0${rule.field ?? ''}` : path, rule.few);
    }
    if (kept.length > rule.size.max) this.add(path, `Keep at most ${rule.size.max} ${rule.name}.`);
    return kept;
  }

  /** A list of sentences or short answers. */
  sentences(
    path: string,
    rows: readonly string[],
    rule: Pick<ListRule<string, string>, 'size' | 'name' | 'few'> & { max: number },
  ): string[] {
    return this.rows(path, rows, {
      ...rule,
      blank: isBlank,
      check: (row, at) => this.text(at, row, rule.max),
    });
  }

  /**
   * Values by language code, as the editor shows them: the learner's languages in their order,
   * then any other. A language left blank is left out.
   */
  languages<E, U>(
    path: string,
    entries: Readonly<Record<string, E>>,
    blank: (entry: E) => boolean,
    check: (entry: E, path: string) => U,
  ): Record<string, U> {
    const codes = Object.keys(entries);
    const ordered = [
      ...this.order.filter((code) => codes.includes(code)),
      ...codes.filter((code) => !this.order.includes(code)),
    ];
    const kept = ordered.flatMap((code) => {
      const entry = entries[code] as E;
      return blank(entry) ? [] : [[code, check(entry, `${path}.${code}`)] as const];
    });
    // The message about the list as a whole shows after its fields.
    const max = LIMITS.translationLanguages;
    if (kept.length > max) this.add(path, `Keep at most ${max} languages.`);
    return Object.fromEntries(kept);
  }
}

type Equivalent = VocabContent['senses'][number]['translations'][string];
const blankEquivalent = (entry: Equivalent) => isBlank(entry.text) && isBlank(entry.note);

function vocab(c: Checker, card: VocabContent): VocabContent {
  return {
    // In the editor's order: the first message is the first field on screen.
    term: c.required('term', card.term, MAX.term, 'Write the word or phrase.'),
    register: c.optional('register', card.register, MAX.register),
    // IPA may be left empty: most learners cannot type it. The card then shows none, and its
    // play buttons still say the word (ADR 0012).
    ipa: {
      us: c.text('ipa.us', card.ipa.us, MAX.ipa),
      uk: c.text('ipa.uk', card.ipa.uk, MAX.ipa),
    },
    senses: c.rows('senses', card.senses, {
      size: SIZE.senses,
      name: 'meanings',
      few: 'Write what it means.',
      field: '.definition',
      blank: (sense) =>
        isBlank(sense.partOfSpeech) &&
        isBlank(sense.definition) &&
        Object.values(sense.translations).every(blankEquivalent),
      check: (sense, path) => ({
        partOfSpeech: c.required(
          `${path}.partOfSpeech`,
          sense.partOfSpeech,
          MAX.partOfSpeech,
          'Write the part of speech, such as noun or verb.',
        ),
        definition: c.required(
          `${path}.definition`,
          sense.definition,
          MAX.definition,
          'Write what it means.',
        ),
        translations: c.languages(
          `${path}.translations`,
          sense.translations,
          blankEquivalent,
          (entry, at) => ({
            text: c.required(
              `${at}.text`,
              entry.text,
              MAX.equivalent,
              'Write the translation, or clear its note.',
            ),
            note: c.optional(`${at}.note`, entry.note, MAX.equivalentNote),
          }),
        ),
      }),
    }),
    examples: c.sentences('examples', card.examples, {
      size: SIZE.examples,
      name: 'examples',
      few: 'Write at least one example.',
      max: MAX.sentence,
    }),
    family: c.rows('family', card.family, {
      size: SIZE.family,
      name: 'related words',
      blank: (member) => isBlank(member.term) && isBlank(member.note),
      check: (member, path) => ({
        term: c.required(
          `${path}.term`,
          member.term,
          MAX.term,
          'Write the word or phrase, or clear its note.',
        ),
        note: c.optional(`${path}.note`, member.note, MAX.relatedNote),
      }),
    }),
    mistakes: c.sentences('mistakes', card.mistakes, {
      size: SIZE.mistakes,
      name: 'mistakes',
      max: MAX.sentence,
    }),
    gaps: c.rows('gaps', card.gaps, {
      size: SIZE.gaps,
      name: 'practice sentences',
      few: 'Write at least one practice sentence.',
      field: '.sentence',
      blank: (gap) =>
        isBlank(gap.sentence) && isBlank(gap.answer) && gap.alternatives.every(isBlank),
      check: (gap, path) => ({
        sentence: c.gap(`${path}.sentence`, gap.sentence),
        answer: c.required(`${path}.answer`, gap.answer, MAX.gapAnswer, 'Write the answer.'),
        alternatives: c.sentences(`${path}.alternatives`, gap.alternatives, {
          size: SIZE.alternatives,
          name: 'other answers',
          max: MAX.gapAnswer,
        }),
      }),
    }),
    notes: c.optional('notes', card.notes, MAX.notes),
  };
}

function grammar(c: Checker, card: GrammarContent): GrammarContent {
  return {
    title: c.required('title', card.title, MAX.title, 'Write the title.'),
    rule: c.required('rule', card.rule, MAX.rule, 'Write the rule.'),
    pattern: c.required('pattern', card.pattern, MAX.pattern, 'Write the pattern.'),
    examples: c.sentences('examples', card.examples, {
      size: SIZE.examples,
      name: 'examples',
      few: 'Write at least one example.',
      max: MAX.sentence,
    }),
    mistakes: c.sentences('mistakes', card.mistakes, {
      size: SIZE.mistakes,
      name: 'mistakes',
      max: MAX.sentence,
    }),
    translations: c.languages<string, string>(
      'translations',
      card.translations,
      isBlank,
      (text, at) => c.text(at, text, MAX.grammarTranslation),
    ),
    prompts: c.rows('prompts', card.prompts, {
      size: SIZE.prompts,
      name: 'practice prompts',
      few: 'Write at least one practice prompt.',
      field: '.prompt',
      blank: (prompt) =>
        isBlank(prompt.prompt) && isBlank(prompt.answer) && isBlank(prompt.explanation),
      check: (prompt, path) => ({
        prompt: c.required(`${path}.prompt`, prompt.prompt, MAX.prompt, 'Write the prompt.'),
        answer: c.required(`${path}.answer`, prompt.answer, MAX.promptAnswer, 'Write the answer.'),
        explanation: c.required(
          `${path}.explanation`,
          prompt.explanation,
          MAX.explanation,
          'Write why the answer is right.',
        ),
      }),
    }),
    notes: c.optional('notes', card.notes, MAX.notes),
  };
}

function question(c: Checker, card: QuestionContent): QuestionContent {
  const example = card.example;
  return {
    question: c.required('question', card.question, MAX.question, 'Write the question.'),
    summary: c.required('summary', card.summary, MAX.summary, 'Write a short answer.'),
    keyPoints: c.sentences('keyPoints', card.keyPoints, {
      size: SIZE.keyPoints,
      name: 'key points',
      few: 'Write at least one key point.',
      max: MAX.keyPoint,
    }),
    example:
      example === undefined || isBlank(example.text)
        ? undefined
        : { text: c.text('example.text', example.text, MAX.example), code: example.code },
    notes: c.optional('notes', card.notes, MAX.notes),
  };
}

/**
 * Checks an edited card; when it passes, returns it tidied for approval. `languages` are the
 * learner's, in their order, which the editor shows first.
 */
export function checkContent(card: CardContent, languages: readonly string[] = []): ContentCheck {
  const c = new Checker(languages);
  const checked: CardContent =
    card.kind === 'vocab'
      ? { kind: 'vocab', content: vocab(c, card.content) }
      : card.kind === 'grammar'
        ? { kind: 'grammar', content: grammar(c, card.content) }
        : { kind: 'question', content: question(c, card.content) };
  return c.issues.length > 0 ? { ok: false, issues: c.issues } : { ok: true, card: checked };
}

/**
 * An empty card of `kind` for the learner to write themselves (screens.md §6, Write it
 * yourself), with the captured text where it goes: the word, the grammar point's title or the
 * question. A list that needs an entry starts with one empty row, so each part to fill in shows
 * a field; a row left empty is left out when the card is checked.
 */
export function blankCard(kind: ItemKind, text: string): CardContent {
  switch (kind) {
    case 'vocab':
      return {
        kind,
        content: {
          term: text,
          ipa: { us: '', uk: '' },
          senses: [{ partOfSpeech: '', definition: '', translations: {} }],
          examples: [''],
          gaps: [{ sentence: '', answer: '', alternatives: [] }],
          family: [],
          mistakes: [],
        },
      };
    case 'grammar':
      return {
        kind,
        content: {
          title: text,
          rule: '',
          pattern: '',
          examples: [''],
          mistakes: [],
          translations: {},
          prompts: [{ prompt: '', answer: '', explanation: '' }],
        },
      };
    case 'question':
      return { kind, content: { question: text, summary: '', keyPoints: [''] } };
  }
}

/** The card with `text` added at the end of its notes, after a blank line. */
export function withNote(card: CardContent, text: string): CardContent {
  const before = card.content.notes?.trim() ?? '';
  const notes = before === '' ? text.trim() : `${before}\n\n${text.trim()}`;
  return card.kind === 'vocab'
    ? { kind: 'vocab', content: { ...card.content, notes } }
    : card.kind === 'grammar'
      ? { kind: 'grammar', content: { ...card.content, notes } }
      : { kind: 'question', content: { ...card.content, notes } };
}

/** Parts shown entry by entry: a changed entry is marked, not its whole list. */
const BY_ENTRY = new Set(['senses', 'examples', 'family', 'mistakes', 'keyPoints']);

/** JSON with object keys in order, so equal content compares equal however it was built. */
function stable(value: unknown): string {
  return JSON.stringify(value, (_, entry: unknown) =>
    entry !== null && typeof entry === 'object' && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)))
      : entry,
  );
}

/** True when both cards say the same. */
export function sameContent(a: CardContent, b: CardContent): boolean {
  return a.kind === b.kind && stable(a.content) === stable(b.content);
}

/**
 * The parts of `after` that are new or differ from `before`, by path: a field ("term"), a part
 * shown as a whole ("gaps", "translations"), or an entry of a list ("examples.2"). An entry
 * that only moved is not new. A part that was removed has nothing left to mark.
 */
export function changedParts(before: CardContent, after: CardContent): Set<string> {
  const old: Record<string, unknown> = before.content;
  const changed = new Set<string>();
  for (const [key, value] of Object.entries(after.content)) {
    if (value === undefined) continue;
    const previous = old[key];
    if (BY_ENTRY.has(key) && Array.isArray(value)) {
      const seen = new Set((Array.isArray(previous) ? previous : []).map(stable));
      value.forEach((entry, index) => {
        if (!seen.has(stable(entry))) changed.add(`${key}.${index}`);
      });
    } else if (stable(value) !== stable(previous)) {
      changed.add(key);
    }
  }
  return changed;
}
