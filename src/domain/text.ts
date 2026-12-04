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
