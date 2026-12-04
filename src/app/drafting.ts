import { createEffect, onCleanup } from 'solid-js';
import { createDraftWorker } from '~/ai/worker';
import { claimDraft, completeDraft, failDraft } from '~/data/drafts';
import type { AppServices } from '~/features/context';

/**
 * Runs the draft worker (architecture.md §5) while the app is open: it drafts Inbox items in
 * the background, as the Inbox listener reports them. It starts once the learner's settings
 * and topics are known, since every draft uses them.
 */
export function startDrafting(app: AppServices): void {
  const { store } = app;
  const worker = createDraftWorker({
    store: {
      claim: (itemId, claimId, now) => claimDraft(store, itemId, claimId, now),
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
      // Wait for what every draft needs; the worker reads it again when a draft starts.
      app.settings();
      app.topics();
      return { items: app.inbox(), online: app.online() };
    },
    ({ items }) => worker.update(items),
  );
  onCleanup(() => worker.stop());
}
