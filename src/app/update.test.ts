import { flush } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { createUpdate, type RegisterOptions } from './update';

function setup() {
  let options: RegisterOptions | undefined;
  const takeOver = vi.fn(async () => {});
  const reload = vi.fn();
  const update = createUpdate((given) => {
    options = given;
    return takeOver;
  }, reload);
  if (!options) throw new Error('registerSW was not called');
  return { update, options, takeOver, reload };
}

describe('createUpdate', () => {
  it('shows the banner when a new version waits, and Reload asks it to take over', () => {
    const { update, options, takeOver, reload } = setup();
    expect(options.immediate).toBe(true);
    options.onNeedRefresh();
    flush();
    expect(update.ready()).toBe(true);

    update.apply();
    expect(takeOver).toHaveBeenCalledOnce();
    // The tab reloads once the new version controls it, not before.
    expect(reload).not.toHaveBeenCalled();
    options.onNeedReload();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('keeps a tab open when another tab switched versions, until its own Reload', () => {
    const { update, options, takeOver, reload } = setup();
    // Another tab pressed Reload: this tab, perhaps in a practice session, must not reload.
    options.onNeedReload();
    flush();
    expect(reload).not.toHaveBeenCalled();
    expect(update.ready()).toBe(true);

    // The new version already controls the tab: Reload only reloads the page.
    update.apply();
    expect(takeOver).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledOnce();
  });
});
