import { createEffect, onCleanup, untrack } from 'solid-js';
import { createDraftWorker } from '~/ai/worker';
import { claimDraft, completeDraft, failDraft } from '~/data/drafts';
import type { SignedInServices } from './services';

/**
 * Runs the draft worker (architecture.md §5) while the app is open: it drafts Inbox items in
 * the background, as the Inbox shows them. It starts once the learner's settings and topics are
 * known, since every draft uses them.
 */
export function startDrafting(app: SignedInServices): void {
  const { store } = app;
  const worker = createDraftWorker({
    store: {
      // The Inbox shows a capture before the server has it, and only a stored one can be claimed.
      claim: async (itemId, claimId, now) =>
        (await app.saves.sent(itemId)) ? claimDraft(store, itemId, claimId, now) : null,
      complete: (itemId, claimId, proposal, provenance, now) =>
        completeDraft(store, itemId, claimId, proposal, provenance, now),
      fail: (itemId, claimId, error, now) => failDraft(store, itemId, claimId, error, now),
    },
    ai: app.ai,
    context: () => {
      const settings = app.settings();
      return {
        languages: settings.translationLanguages,
        aboutMe: settings.aboutMe,
        topics: app.topics().map((topic) => topic.name),
      };
    },
    now: app.now,
    newId: () => crypto.randomUUID(),
    setTimer: (run, ms) => {
      const id = setTimeout(run, ms);
      return () => clearTimeout(id);
    },
    online: app.online,
  });

  createEffect(
    () => {
      // This device's copy of the Inbox may hold items that were drafted elsewhere since.
      app.whenSynced();
      // Wait for what every draft needs; the worker reads it again when a draft starts.
      app.settings();
      app.topics();
      return { items: app.inbox(), online: app.online() };
    },
    // The worker is not reactive: it reads the connection and the context itself when it needs
    // them, now or from a timer. This effect tracks them and tells it when to look again.
    ({ items }) => untrack(() => worker.update(items)),
  );
  onCleanup(() => worker.stop());
}
