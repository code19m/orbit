import { createMemo, For, Show } from 'solid-js';
import type { VocabContent } from '~/domain/content';
import type { CardContent } from '~/domain/edit';
import { useLanguageOrder } from './languages';

/**
 * What a card says, on one line of a list: a word's translations in the learner's order, or its
 * definition when it has none; a rule's pattern; a question's short answer.
 */
export function Gloss(props: { card: CardContent }) {
  const words = createMemo(() => (props.card.kind === 'vocab' ? props.card.content : undefined));
  return (
    <Show when={words()} fallback={lineOf(props.card)}>
      {(content) => <Meaning content={content()} />}
    </Show>
  );
}

function lineOf(card: CardContent): string {
  if (card.kind === 'grammar') return card.content.pattern;
  return card.kind === 'question' ? card.content.summary : '';
}

/** A word's first sense: the one from the captured sentence (learning-model.md §2). */
function Meaning(props: { content: VocabContent }) {
  const order = useLanguageOrder();
  const translations = createMemo(() => {
    const first = props.content.senses[0]?.translations ?? {};
    return order(Object.keys(first)).flatMap((code) => {
      const text = first[code]?.text;
      return text === undefined ? [] : [{ code, text }];
    });
  });
  return (
    <Show when={translations().length > 0} fallback={props.content.senses[0]?.definition}>
      <For each={translations()}>
        {(translation, index) => (
          <>
            {index() > 0 ? ' · ' : ''}
            <span lang={translation.code}>{translation.text}</span>
          </>
        )}
      </For>
    </Show>
  );
}
