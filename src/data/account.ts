import * as v from 'valibot';
import { PREFS_PREFIX } from '~/platform';

/** The signed-in Google account, as the app shows it. */
export interface Account {
  uid: string;
  name: string | null;
  email: string | null;
  photoUrl: string | null;
}

const KEY = `${PREFS_PREFIX}account`;

const AccountSchema = v.object({
  uid: v.pipe(v.string(), v.nonEmpty()),
  name: v.nullable(v.string()),
  email: v.nullable(v.string()),
  photoUrl: v.nullable(v.string()),
});

/**
 * The account that was signed in on this device last, or null (ADR 0018). A start shows its app
 * at once, while Firebase restores the session, which takes a few round trips. Local storage can
 * be read before the first frame. It can also be blocked or hold bad data: then there is none,
 * and the start waits for Firebase.
 */
export function rememberedAccount(): Account | null {
  try {
    const stored = v.safeParse(AccountSchema, JSON.parse(localStorage.getItem(KEY) ?? 'null'));
    return stored.success ? stored.output : null;
  } catch {
    return null;
  }
}

/** Remembers the signed-in account for the next start; null forgets it. */
export function rememberAccount(account: Account | null): void {
  try {
    if (account === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(account));
  } catch {
    // Storage is blocked or full: the next start waits for Firebase.
  }
}
