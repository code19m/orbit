import { useApp } from '~/features/context';

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

/** A language's English name, such as "Uzbek" for "uz". */
export const languageName = (code: string): string => languageNames.of(code) ?? code;

/**
 * The language codes to show, in the learner's order (Settings, first language first), then
 * any other the card has. A card keeps the languages it was drafted with.
 */
export function useLanguageOrder() {
  const app = useApp();
  return (codes: readonly string[]): string[] => {
    const order = app.settings().translationLanguages;
    return [
      ...order.filter((code) => codes.includes(code)),
      ...codes.filter((code) => !order.includes(code)),
    ];
  };
}

/**
 * The languages a card can be edited in: the learner's, in their order, then any other the
 * card has. A language the card lacks can be added by writing it.
 */
export function useEditLanguages() {
  const app = useApp();
  return (codes: readonly string[]): string[] => {
    const order = app.settings().translationLanguages;
    return [...order, ...codes.filter((code) => !order.includes(code))];
  };
}
