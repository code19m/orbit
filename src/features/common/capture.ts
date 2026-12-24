import { type Capture, newItemId } from '~/data/items';
import type { AppServices } from '~/features/context';
import { showToast } from '~/ui';

const SAVED = 'Saved. The AI is drafting the card.';

/** What to say about a capture without a connection: where it is until the server has it. */
export const savedHere = (app: Pick<AppServices, 'keeps'>) =>
  app.keeps()
    ? 'Saved on this device.'
    : 'Not saved yet. Keep Orbit open until you are back online.';

/** Saves a capture in the background and says so, with Undo. */
export function saveCapture(app: AppServices, capture: Capture): void {
  const itemId = newItemId(app.store);
  void app.save({ kind: 'capture', itemId, capture });
  showToast({
    message: app.online() ? SAVED : savedHere(app),
    action: { label: 'Undo', onAction: () => void app.save({ kind: 'uncapture', itemId }) },
  });
}
