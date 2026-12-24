import { useApp } from '~/features/context';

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
