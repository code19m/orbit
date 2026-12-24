import { type Capture, newItemId } from '~/data/items';
import type { AppServices } from '~/features/context';
import { showToast } from '~/ui';

const SAVED = 'Saved. The AI is drafting the card.';
const SAVED_HERE = 'Saved on this device until you are back online.';

/** Saves a capture in the background and says so, with Undo. */
export function saveCapture(app: AppServices, capture: Capture): void {
  const itemId = newItemId(app.store);
  void app.save({ kind: 'capture', itemId, capture });
  showToast({
    message: app.online() ? SAVED : SAVED_HERE,
    action: { label: 'Undo', onAction: () => void app.save({ kind: 'uncapture', itemId }) },
  });
}
