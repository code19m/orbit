import {
  createEffect,
  createMemo,
  createSignal,
  Match,
  onCleanup,
  onSettled,
  Show,
  Switch,
} from 'solid-js';
import {
  type AnswerMatch,
  lookAlikesOf,
  matchAnswer,
  normalizeAnswer,
  ratingForCheck,
  ratingForMatch,
} from '~/domain/answer';
import { GAP, type Gap, type PracticePrompt, type SentenceCheck } from '~/domain/content';
import { fallbackExercise, rotate } from '~/domain/exercise';
import { type Exercise, Rating } from '~/domain/model';
import { CardView } from '~/features/card';
import { needsConnection, ownsKeys } from '~/features/common';
import { useApp } from '~/features/context';
import { VoiceTextField } from '~/features/voice';
import { BottomBar, Button, ShimmerText, Surface } from '~/ui';
import styles from './Step.module.css';
import type { Turn } from './session';

/** The exercises the learner grades with Forgot and Remembered (learning-model.md §6). */
const SELF_GRADED: ReadonlySet<Exercise> = new Set(['recognize', 'recall', 'apply', 'answer']);

/**
 * The heading above each card: what to do. The card's own title (the word, the rule, the
 * question) can be the answer, so it is never the heading before the answer (screens.md §7).
 */
const INSTRUCTIONS: Readonly<Record<Exercise, string>> = {
  recognize: 'What does it mean in this sentence?',
  recall: 'Which word or phrase has this meaning?',
  'fill-gap': 'Fill the gap',
  'use-it': 'Use it in a sentence',
  apply: 'Use the rule',
  answer: 'Answer from memory',
};

const MATCH_VERDICTS: Readonly<Record<AnswerMatch, string>> = {
  exact: 'Correct.',
  typo: 'Accepted, check the spelling.',
  wrong: 'Not correct.',
};

const CHECK_VERDICTS: Readonly<Record<SentenceCheck['verdict'], string>> = {
  correct: 'Correct.',
  minor: 'Almost correct.',
  wrong: 'Not correct.',
};

/** The sentence check failed: the card falls back to fill the gap (learning-model.md §8). */
const CHECK_FAILED = 'Could not check your sentence. Fill the gap instead.';

/** Controls that act on Space and Enter themselves. */
const CONTROLS = 'a, button, [role="button"]';

/** Where the card is: asking, the answer shown, or a typed answer checked. */
type Stage =
  | { name: 'asking' }
  | { name: 'checking' }
  | { name: 'revealed' }
  | { name: 'matched'; match: AnswerMatch; answer: string }
  | { name: 'judged'; check: SentenceCheck; sentence: string };

export interface StepProps {
  turn: Turn;
  online: boolean;
  /** The grade being saved, while its write runs. */
  saving: Rating | null;
  /** Saves the grade; the session moves on when the write succeeds. */
  onGrade: (rating: Rating, exercise: Exercise, elapsedMs: number) => void;
}

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

/** True for the digit key, on the main row or the number pad, whatever the layout. */
function isDigit(event: KeyboardEvent, digit: 1 | 2): boolean {
  return event.key === String(digit) || event.code === `Digit${digit}`;
}

/**
 * One card of the session (screens.md §7): the exercise, then the answer or the result of the
 * check, then the grade. Feedback always shows before the next card, and is announced.
 */
export function Step(props: StepProps) {
  const app = useApp();
  // When the card was shown; the review log keeps the time to the grade.
  const shownAt = app.now().getTime();
  const [stage, setStage] = createSignal<Stage>({ name: 'asking' });
  const [text, setText] = createSignal('');
  // The sentence check failed: the card is practised as fill the gap instead.
  const [fellBack, setFellBack] = createSignal(false);
  // Read by the handlers: the signals show a new value only after the next flush.
  let checking: AbortController | null = null;
  let heading: HTMLHeadingElement | undefined;
  let field: HTMLInputElement | HTMLTextAreaElement | undefined;
  // Leaving the card stops its sentence check. What the check writes after that changes
  // nothing: the card and its state are gone.
  onCleanup(() => checking?.abort());

  const exercise = (): Exercise =>
    fellBack() ? fallbackExercise(props.turn.exercise) : props.turn.exercise;
  const selfGraded = () => SELF_GRADED.has(exercise());
  const vocab = () => (props.turn.kind === 'vocab' ? props.turn.content : undefined);
  const grammar = () => (props.turn.kind === 'grammar' ? props.turn.content : undefined);
  const question = () => (props.turn.kind === 'question' ? props.turn.content : undefined);
  // Each review shows the next example, gap or prompt (learning-model.md §8, rotation).
  const example = () => rotate(vocab()?.examples ?? [], props.turn.card.rotation) ?? '';
  const gap = () => rotate(vocab()?.gaps ?? [], props.turn.card.rotation) as Gap | undefined;
  const prompt = () =>
    rotate(grammar()?.prompts ?? [], props.turn.card.rotation) as PracticePrompt | undefined;
  const meaning = () => vocab()?.senses[0];

  const answered = () => stage().name !== 'asking' && stage().name !== 'checking';
  /** The grade a checked answer earned; the learner grades the other exercises. */
  const earned = createMemo((): Rating | null => {
    const current = stage();
    if (current.name === 'matched') return ratingForMatch(current.match);
    if (current.name === 'judged') return ratingForCheck(current.check);
    return null;
  });
  const showsField = () =>
    !answered() && (exercise() === 'fill-gap' || exercise() === 'use-it' || exercise() === 'apply');
  const blank = () => text().trim() === '';

  const grade = (rating: Rating) => {
    if (!answered() || props.saving !== null || !props.online) return;
    props.onGrade(rating, exercise(), app.now().getTime() - shownAt);
  };

  const reveal = () => {
    if (selfGraded() && stage().name === 'asking') setStage({ name: 'revealed' });
  };

  const checkSentence = async (sentence: string) => {
    const content = vocab();
    const sense = meaning();
    if (!content || !sense || checking || !app.online()) return;
    const controller = new AbortController();
    checking = controller;
    setStage({ name: 'checking' });
    try {
      const check = await app.ai.checkSentence(
        { term: content.term, definition: sense.definition, sentence },
        { signal: controller.signal },
      );
      setStage({ name: 'judged', check, sentence });
    } catch {
      setText('');
      setFellBack(true);
      setStage({ name: 'asking' });
    } finally {
      checking = null;
    }
  };

  /** Check (Enter): grade a typed answer. Continue (Enter again): save that grade. */
  const submit = () => {
    if (stage().name === 'checking') return;
    const rating = earned();
    if (rating !== null) {
      grade(rating);
      return;
    }
    if (exercise() === 'apply') {
      reveal();
      return;
    }
    if (blank()) return;
    const answer = text().trim();
    if (exercise() === 'use-it') {
      void checkSentence(answer);
      return;
    }
    const content = vocab();
    const target = gap();
    if (!content || !target) return;
    const match = matchAnswer(answer, target.answer, target.alternatives, lookAlikesOf(content));
    setStage({ name: 'matched', match, answer });
  };

  // Space shows the answer, 1 and 2 grade, Enter checks or continues (screens.md §10). None
  // fires while typing; Space and Enter on a focused button are that button's own.
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.altKey || event.metaKey || event.ctrlKey) {
      return;
    }
    if (ownsKeys(event)) return;
    const onControl = event.target instanceof Element && event.target.closest(CONTROLS) !== null;
    if (event.key === ' ' && !onControl && selfGraded() && stage().name === 'asking') {
      event.preventDefault();
      reveal();
    } else if ((isDigit(event, 1) || isDigit(event, 2)) && selfGraded() && answered()) {
      event.preventDefault();
      grade(isDigit(event, 1) ? Rating.Forgot : Rating.Remembered);
    } else if (event.key === 'Enter' && !onControl && !selfGraded()) {
      event.preventDefault();
      submit();
    }
  };

  // Enter in the answer field checks, also in the sentence field, where a sentence needs no
  // new line; ⌘/Ctrl+Enter does the same (screens.md §1).
  const onFieldKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    submit();
  };

  // A new card starts in its field, or on its heading, so the keys work at once and a screen
  // reader starts from the new card.
  onSettled(() => {
    (field ?? heading)?.focus();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });
  // The control that had focus can leave with a change (Show answer, Check): focus moves to
  // the card, never to the page. After a failed sentence check, the new field takes it.
  createEffect(
    () => stage().name,
    (name, previous) => {
      if (previous === undefined) return;
      const target = name === 'asking' && field?.isConnected ? field : heading;
      const active = document.activeElement;
      if (name === 'asking' || active === null || active === document.body) target?.focus();
    },
  );

  const hint = () => {
    if (props.online) return undefined;
    if (answered()) return needsConnection('Saving');
    return exercise() === 'use-it' ? needsConnection('Checking') : undefined;
  };

  /** What screen readers hear when the answer or the result appears. */
  const announcement = () => {
    const current = stage();
    if (current.name === 'matched') {
      const answer = current.match === 'exact' ? '' : ` The answer is ${gap()?.answer}.`;
      return `${MATCH_VERDICTS[current.match]}${answer}`;
    }
    if (current.name === 'judged') {
      const { verdict, corrected, explanation } = current.check;
      const better = corrected ? ` Corrected: ${corrected}` : '';
      return `${CHECK_VERDICTS[verdict]}${better} ${explanation}`;
    }
    if (current.name === 'revealed') return `Answer: ${shortAnswer()}`;
    return fellBack() ? CHECK_FAILED : '';
  };
  const shortAnswer = () => {
    switch (exercise()) {
      case 'recognize':
        return meaning()?.definition ?? '';
      case 'apply':
        return prompt()?.answer ?? '';
      case 'answer':
        return question()?.summary ?? '';
      default:
        return vocab()?.term ?? '';
    }
  };

  return (
    <div class={styles.step}>
      <p class="visually-hidden" role="status">
        {announcement()}
      </p>
      <Surface as="article" class={styles.card}>
        <h2 ref={heading} class={styles.instruction} tabindex={-1}>
          {INSTRUCTIONS[exercise()]}
        </h2>
        <Show when={fellBack()}>
          <p class={styles.notice}>{CHECK_FAILED}</p>
        </Show>

        <Switch>
          <Match when={exercise() === 'recognize' ? vocab() : undefined}>
            {(content) => (
              <div class={styles.prompt}>
                <p class={styles.display}>{content().term}</p>
                <Show when={answered()}>
                  <CardView
                    kind="vocab"
                    content={content()}
                    parts={['register', 'pronunciation']}
                    class={styles.reveal}
                  />
                </Show>
                <Sentence text={example()} term={content().term} />
              </div>
            )}
          </Match>
          <Match when={exercise() === 'recall' ? meaning() : undefined}>
            {(sense) => (
              <div class={styles.prompt}>
                <p class={styles.partOfSpeech}>{sense().partOfSpeech}</p>
                <p class={styles.lead}>{sense().definition}</p>
                <FirstTranslation translations={sense().translations} />
              </div>
            )}
          </Match>
          <Match when={exercise() === 'fill-gap' ? gap() : undefined}>
            {(target) => <GapSentence gap={target()} filled={stage().name === 'matched'} />}
          </Match>
          <Match when={exercise() === 'use-it' ? vocab() : undefined}>
            {(content) => (
              <div class={styles.prompt}>
                <p class={styles.display}>{content().term}</p>
                <p class={styles.lead}>{meaning()?.definition}</p>
              </div>
            )}
          </Match>
          <Match when={exercise() === 'apply' ? prompt() : undefined}>
            {(current) => <p class={styles.lead}>{current().prompt}</p>}
          </Match>
          <Match when={exercise() === 'answer' ? question() : undefined}>
            {(content) => <p class={styles.question}>{content().question}</p>}
          </Match>
        </Switch>

        <Show when={showsField()}>
          <VoiceTextField
            label={exercise() === 'use-it' ? 'Your sentence' : 'Your answer'}
            description={
              exercise() === 'apply' ? 'Optional. You can also answer in your head.' : undefined
            }
            value={text()}
            onChange={setText}
            multiline={exercise() === 'use-it'}
            rows={2}
            disabled={stage().name === 'checking'}
            // The answer is the learner's own: no past answers, corrections or capitals.
            autocomplete="off"
            autocorrect="off"
            autocapitalize="none"
            spellcheck={false}
            enterKeyHint="done"
            onKeyDown={onFieldKey}
            ref={(node) => {
              field = node;
            }}
          />
        </Show>
        <Show when={stage().name === 'checking'}>
          <ShimmerText>Checking your sentence</ShimmerText>
        </Show>

        <Show when={answered()}>
          <Answer
            turn={props.turn}
            exercise={exercise()}
            stage={stage()}
            gap={gap()}
            prompt={prompt()}
            typed={text().trim()}
          />
        </Show>
      </Surface>

      <BottomBar class={styles.bar}>
        <Switch>
          <Match when={selfGraded() && !answered()}>
            <Button shortcut="Space" aria-keyshortcuts="Space" onClick={reveal}>
              Show answer
            </Button>
          </Match>
          <Match when={selfGraded()}>
            <div class={styles.grades}>
              <Button
                variant="secondary"
                shortcut="1"
                aria-keyshortcuts="1"
                busy={props.saving === Rating.Forgot}
                disabled={!props.online || props.saving === Rating.Remembered}
                onClick={() => grade(Rating.Forgot)}
              >
                Forgot
              </Button>
              <Button
                variant="secondary"
                shortcut="2"
                aria-keyshortcuts="2"
                busy={props.saving === Rating.Remembered}
                disabled={!props.online || props.saving === Rating.Forgot}
                onClick={() => grade(Rating.Remembered)}
              >
                Remembered
              </Button>
            </div>
          </Match>
          <Match when={earned()}>
            {(rating) => (
              <Button
                shortcut="↵"
                aria-keyshortcuts="Enter"
                busy={props.saving !== null}
                disabled={!props.online}
                onClick={() => grade(rating())}
              >
                Continue
              </Button>
            )}
          </Match>
          <Match when={true}>
            <Button
              shortcut="↵"
              aria-keyshortcuts="Enter"
              busy={stage().name === 'checking'}
              disabled={blank() || (exercise() === 'use-it' && !props.online)}
              onClick={submit}
            >
              Check
            </Button>
          </Match>
        </Switch>
        <Show when={hint()}>{(message) => <p class={styles.hint}>{message()}</p>}</Show>
      </BottomBar>
    </div>
  );
}

/** The answer, or the result of the check, below the exercise. */
function Answer(props: {
  turn: Turn;
  exercise: Exercise;
  stage: Stage;
  gap: Gap | undefined;
  prompt: PracticePrompt | undefined;
  typed: string;
}) {
  const vocab = () => (props.turn.kind === 'vocab' ? props.turn.content : undefined);
  const question = () => (props.turn.kind === 'question' ? props.turn.content : undefined);
  const matched = () => (props.stage.name === 'matched' ? props.stage : undefined);
  const judged = () => (props.stage.name === 'judged' ? props.stage : undefined);
  // What the learner wrote differs from the answer shown: show both.
  const differs = () => {
    const current = matched();
    return (
      current !== undefined &&
      normalizeAnswer(current.answer) !== normalizeAnswer(props.gap?.answer ?? '')
    );
  };

  return (
    <Switch>
      {/* The meaning has a line of its own above it. */}
      <Match when={props.exercise === 'recognize' ? vocab() : undefined}>
        {(content) => (
          <CardView
            kind="vocab"
            content={content()}
            parts={['definitions', 'translations']}
            class={styles.reveal}
          />
        )}
      </Match>
      <Match when={true}>
        <div class={[styles.answer, styles.reveal]}>
          <Switch>
            <Match when={props.exercise === 'recall' ? vocab() : undefined}>
              {(content) => (
                <CardView
                  kind="vocab"
                  content={content()}
                  parts={['term', 'register', 'pronunciation']}
                />
              )}
            </Match>
            <Match when={matched()}>
              {(current) => (
                <>
                  <p class={styles.verdict}>{MATCH_VERDICTS[current().match]}</p>
                  <Show when={differs()}>
                    <Labelled label="You wrote">{current().answer}</Labelled>
                  </Show>
                  <Show when={vocab()}>
                    {(content) => (
                      <CardView
                        kind="vocab"
                        content={content()}
                        parts={['term', 'pronunciation']}
                      />
                    )}
                  </Show>
                </>
              )}
            </Match>
            <Match when={judged()}>
              {(current) => (
                <>
                  <p class={styles.verdict}>{CHECK_VERDICTS[current().check.verdict]}</p>
                  <Labelled label="You wrote">{current().sentence}</Labelled>
                  <Show when={current().check.corrected}>
                    {(corrected) => <Labelled label="Corrected">{corrected()}</Labelled>}
                  </Show>
                  <p class={styles.explanation}>{current().check.explanation}</p>
                </>
              )}
            </Match>
            <Match when={props.exercise === 'apply' ? props.prompt : undefined}>
              {(current) => (
                <>
                  <Show when={props.typed}>
                    {(typed) => <Labelled label="You wrote">{typed()}</Labelled>}
                  </Show>
                  <Labelled label="Answer" strong>
                    {current().answer}
                  </Labelled>
                  <p class={styles.explanation}>{current().explanation}</p>
                </>
              )}
            </Match>
            <Match when={question()}>
              {(content) => (
                <CardView kind="question" content={content()} parts={['summary', 'keyPoints']} />
              )}
            </Match>
          </Switch>
        </div>
      </Match>
    </Switch>
  );
}

/** A short line with a label before it, such as "You wrote". */
function Labelled(props: { label: string; strong?: boolean; children: string }) {
  return (
    <p class={styles.labelled}>
      <span class={styles.label}>{props.label}</span>
      <span class={[styles.value, props.strong && styles.strong]}>{props.children}</span>
    </p>
  );
}

/**
 * The part of `sentence` where `term` starts a word, to the end of that word, so "regarded"
 * shows for "regard". Null when the sentence does not use the term as it is written.
 */
function findTerm(sentence: string, term: string): [string, string, string] | null {
  const escaped = term.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (escaped === '') return null;
  const found = new RegExp(`(?<!\\p{L})${escaped}\\p{L}*`, 'iu').exec(sentence);
  if (!found) return null;
  const end = found.index + found[0].length;
  return [sentence.slice(0, found.index), found[0], sentence.slice(end)];
}

/** An example sentence with the word marked. */
function Sentence(props: { text: string; term: string }) {
  const parts = () => findTerm(props.text, props.term);
  return (
    <p class={styles.sentence}>
      <Show when={parts()} fallback={props.text}>
        {(found) => (
          <>
            {found()[0]}
            <mark class={styles.mark}>{found()[1]}</mark>
            {found()[2]}
          </>
        )}
      </Show>
    </p>
  );
}

/** A fill-the-gap sentence: a blank line, then the answer in its place once checked. */
function GapSentence(props: { gap: Gap; filled: boolean }) {
  const parts = () => props.gap.sentence.split(GAP);
  return (
    <p class={styles.sentence}>
      {parts()[0]}
      <Show
        when={props.filled}
        fallback={
          <span class={styles.blank}>
            <span class="visually-hidden">blank</span>
          </span>
        }
      >
        <mark class={styles.mark}>{props.gap.answer}</mark>
      </Show>
      {parts()[1]}
    </p>
  );
}

/** The equivalent in the learner's first language that the card has (Settings order). */
function FirstTranslation(props: { translations: Readonly<Record<string, { text: string }>> }) {
  const app = useApp();
  const first = () => {
    const codes = Object.keys(props.translations);
    const code =
      app.settings().translationLanguages.find((language) => codes.includes(language)) ?? codes[0];
    const value = code === undefined ? undefined : props.translations[code];
    return code === undefined || value === undefined
      ? undefined
      : { code, name: languageNames.of(code) ?? code, text: value.text };
  };
  return (
    <Show when={first()}>
      {(entry) => (
        <p class={styles.translation}>
          <span class={styles.label}>{entry().name}</span>
          <span lang={entry().code} class={styles.value}>
            {entry().text}
          </span>
        </p>
      )}
    </Show>
  );
}
