import { useApp } from '~/features/context';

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
