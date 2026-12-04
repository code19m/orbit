// A .tsx test so it runs in the dom project, which loads Solid's browser build, as the app does:
// a signal write shows after flush(). The node project loads Solid's server build, where a signal
// read shows a write at once and only memos and effects do not update.
import { createRoot, flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { FakeEventSource } from '~/test/fake-events';
import { createOnline } from './connectivity';

class FakeWindow extends FakeEventSource<{ online: undefined; offline: undefined }> {
  readonly navigator: { onLine: boolean };

  constructor(onLine: boolean) {
    super();
    this.navigator = { onLine };
  }
}

describe('createOnline', () => {
  it('starts from navigator.onLine and follows online and offline events', () => {
    const win = new FakeWindow(false);
    const online = createOnline(win);
    expect(online()).toBe(false);

    win.emit('online', undefined);
    flush();
    expect(online()).toBe(true);

    win.emit('offline', undefined);
    flush();
    expect(online()).toBe(false);
  });

  it('removes its listeners when its owner is disposed', () => {
    const win = new FakeWindow(true);
    const dispose = createRoot((dispose) => {
      createOnline(win);
      return dispose;
    });
    expect(win.listenerCount).toBe(2);

    dispose();
    expect(win.listenerCount).toBe(0);
  });
});
