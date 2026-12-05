import { LIMITS } from './model';
import { cutText } from './text';

/**
 * Capture input (PRODUCT.md "Operating Context"): quick add, paste many, and the Android
 * share target. Capture never asks for anything that can wait.
 */

/** The most lines one "paste many" turns into items. */
export const PASTE_MANY_MAX = 200;

/** Trims, joins runs of spaces and keeps at most one empty line between paragraphs. */
export function cleanText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export type CaptureCheck = { ok: true; text: string } | { ok: false; reason: 'empty' | 'too-long' };

/** Checks captured text before it is saved. */
export function checkCapture(text: string): CaptureCheck {
  const cleaned = cleanText(text);
  if (cleaned === '') return { ok: false, reason: 'empty' };
  if (cleaned.length > LIMITS.itemText) return { ok: false, reason: 'too-long' };
  return { ok: true, text: cleaned };
}

/** List markers at the start of a pasted line: "-", "*", "•", "1.", "2)", "Q:", "Q3." */
const LIST_MARKER = /^(?:[-*•‣◦]|\d{1,3}[.)]|q\d{0,3}[:.])\s+/i;

/** One pasted line as the item it becomes: without its list marker, cleaned. */
function lineItem(raw: string): string {
  return cleanText(raw.trimStart().replace(LIST_MARKER, ''));
}

/**
 * "Paste many": each non-empty line becomes one item. List markers are removed, duplicates
 * (ignoring case) are dropped, and lines over the length limit are left out.
 */
export function splitLines(text: string): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = lineItem(raw);
    const key = line.toLowerCase();
    if (line === '' || line.length > LIMITS.itemText || seen.has(key)) continue;
    seen.add(key);
    lines.push(line);
    if (lines.length === PASTE_MANY_MAX) break;
  }
  return lines;
}

/**
 * "Paste many" after a save: the pasted text without the lines whose items were saved (and
 * their repeats) and without blank lines. Every other line stays as it was typed: lines a
 * failed batch did not save, lines past {@link PASTE_MANY_MAX}, and lines too long to save.
 */
export function unsavedLines(text: string, saved: readonly string[]): string {
  const done = new Set(saved.map((line) => line.toLowerCase()));
  return text
    .split(/\r?\n/)
    .filter((raw) => {
      const line = lineItem(raw);
      return line !== '' && !done.has(line.toLowerCase());
    })
    .join('\n');
}

export interface SharedData {
  title?: string | undefined;
  text?: string | undefined;
  url?: string | undefined;
}

export interface SharedCapture {
  text: string;
  /** Where it came from: the shared link, or the page title when there is no link. */
  source?: string | undefined;
}

const URL_PATTERN = /https?:\/\/\S+/;

/** Trims sentence punctuation after a link, but keeps a bracket the link opened itself. */
function trimLink(link: string): string {
  const trimmed = link.replace(/[.,;:!?'"’”]+$/, '');
  const unbalanced = trimmed.endsWith(')') && trimmed.split(')').length > trimmed.split('(').length;
  const next = unbalanced ? trimmed.slice(0, -1) : trimmed;
  return next === link ? link : trimLink(next);
}

/**
 * Turns Web Share Target data into a capture. Apps differ: some put the link in `url`, some
 * at the end of `text`, and a shared page may have only a title and a link.
 * Returns null when nothing usable was shared.
 */
export function fromShare(data: SharedData): SharedCapture | null {
  const title = cleanText(data.title ?? '');
  const shared = cleanText(data.text ?? '');
  const given = cleanText(data.url ?? '');
  const found = URL_PATTERN.exec(shared)?.[0] ?? '';
  const url = given || trimLink(found);
  // The link leaves the text, with the punctuation after it when the app put it there.
  const inText = found !== '' && found.startsWith(url);
  const body = cleanText(shared.replace(inText ? found : url, ''));
  const text = cutText(body || title || url, LIMITS.itemText);
  if (text === '') return null;
  const source = cutText(url || (body ? title : ''), LIMITS.contextSource);
  return source && source !== text ? { text, source } : { text };
}
