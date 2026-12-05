/**
 * Cuts text to at most `max` UTF-16 code units, the unit of JavaScript's `length` and of
 * `LIMITS` in model.ts. A plain `slice` can split a character outside the Basic Multilingual Plane,
 * such as an emoji, and leave half of it; Firestore cannot store that, so the half goes too.
 */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  const halfCharacter = last >= 0xd800 && last <= 0xdbff;
  return halfCharacter ? cut.slice(0, -1) : cut;
}

/**
 * The apostrophes keyboards and phones type: ‘ ’ ʻ ʼ ` ´, and the fullwidth ＇ of East Asian
 * keyboards. Uzbek writes "O‘zbek" with ‘ or ʻ, and many keyboards give ' or ’ instead.
 */
const APOSTROPHES = /[‘’ʻʼ`´＇]/g;

/** Text with every apostrophe as ', so "O‘zbek" and "O'zbek" compare as the same word. */
export function foldApostrophes(text: string): string {
  return text.replace(APOSTROPHES, "'");
}
