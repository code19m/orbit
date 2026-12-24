// A .tsx test so it runs in the dom project, which loads Solid's browser build, as the app does:
// a signal write shows after flush(). The node project loads Solid's server build, where a signal
// read shows a write at once and only memos and effects do not update.
import { createRoot, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeEventSource } from '~/test/fake-events';
import { type Connection, createConnection } from './connectivity';

class FakeWindow extends FakeEventSource<{ online: undefined; offline: undefined }> {
  readonly navigator: { onLine: boolean };
  readonly document = Object.assign(new FakeEventSource<{ visibilitychange: undefined }>(), {
    visibilityState: 'visible' as DocumentVisibilityState,
  });

  constructor(onLine = true) {
    super();
    this.navigator = { onLine };
  }

  /** The browser finds a network, or loses it. */
  network(onLine: boolean): void {
    this.navigator.onLine = onLine;
    this.emit(onLine ? 'online' : 'offline', undefined);
  }

  show(visibilityState: DocumentVisibilityState): void {
    this.document.visibilityState = visibilityState;
    this.document.emit('visibilitychange', undefined);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const online = (connection: Connection) => {
  flush();
  return connection.online();
};

describe('createConnection', () => {
  it('takes the browser’s word while there is no server to ask', () => {
    const win = new FakeWindow(false);
    const connection = createConnection(win);
    expect(online(connection)).toBe(false);

    win.network(true);
    expect(online(connection)).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(online(connection)).toBe(true);

    win.network(false);
    expect(online(connection)).toBe(false);
  });

  it('removes its listeners when its owner is disposed', () => {
    const win = new FakeWindow();
    const dispose = createRoot((dispose) => {
      createConnection(win);
      return dispose;
    });
    expect(win.listenerCount + win.document.listenerCount).toBe(3);

    dispose();
    expect(win.listenerCount + win.document.listenerCount).toBe(0);
  });

  describe('with a server', () => {
    function follow(win: FakeWindow) {
      const connection = createConnection(win);
      let tell: (reached: boolean) => void = () => {};
      const reconnect = vi.fn();
      const stopped = vi.fn();
      const stop = connection.follow({
        follow: (next) => {
          tell = next;
          return stopped;
        },
        reconnect,
      });
      return { connection, tell: (reached: boolean) => tell(reached), reconnect, stop, stopped };
    }

    it('gives the server ten seconds for its first answer', () => {
      const { connection, tell } = follow(new FakeWindow());
      vi.advanceTimersByTime(9_999);
      expect(online(connection)).toBe(true);
      vi.advanceTimersByTime(1);
      expect(online(connection)).toBe(false);

      tell(true);
      expect(online(connection)).toBe(true);
      vi.advanceTimersByTime(60_000);
      expect(online(connection)).toBe(true);
    });

    it('believes the server, not a browser that reports no network by mistake', () => {
      const win = new FakeWindow(false);
      const { connection, tell } = follow(win);
      expect(online(connection)).toBe(false);

      tell(true);
      expect(online(connection)).toBe(true);
      win.network(true);
      win.network(false);
      vi.advanceTimersByTime(60_000);
      expect(online(connection)).toBe(true);
    });

    it('says nothing about a short drop', () => {
      const { connection, tell } = follow(new FakeWindow());
      tell(true);
      tell(false);
      vi.advanceTimersByTime(1_999);
      expect(online(connection)).toBe(true);
      tell(true);
      vi.advanceTimersByTime(60_000);
      expect(online(connection)).toBe(true);

      tell(false);
      vi.advanceTimersByTime(2_000);
      expect(online(connection)).toBe(false);
    });

    it('says at once that the connection is gone when the browser has none either', () => {
      const win = new FakeWindow();
      const { connection, tell } = follow(win);
      tell(true);
      win.network(false);
      tell(false);
      expect(online(connection)).toBe(false);

      // A network is not a connection yet: the server has to answer.
      win.network(true);
      expect(online(connection)).toBe(false);
      tell(true);
      expect(online(connection)).toBe(true);
    });

    describe('that stays out of reach', () => {
      const stuck = (connection: Connection) => {
        flush();
        return connection.stuck();
      };

      it.each([
        ['never answered', undefined],
        ['was lost', false],
      ])('is stuck after half a minute on a working network, when it %s', (_, answer) => {
        const { connection, tell } = follow(new FakeWindow());
        if (answer === false) {
          tell(true);
          tell(false);
        }
        vi.advanceTimersByTime(29_999);
        expect(stuck(connection)).toBe(false);
        vi.advanceTimersByTime(1);
        expect(stuck(connection)).toBe(true);
        // The same answer again changes nothing.
        tell(false);
        vi.advanceTimersByTime(5_000);
        expect(online(connection)).toBe(false);

        tell(true);
        expect(stuck(connection)).toBe(false);
        vi.advanceTimersByTime(60_000);
        expect(stuck(connection)).toBe(false);
      });

      it('counts from the last answer, also when it is told again and again', () => {
        const { connection, tell } = follow(new FakeWindow());
        tell(false);
        vi.advanceTimersByTime(20_000);
        tell(false);
        vi.advanceTimersByTime(10_000);
        expect(stuck(connection)).toBe(true);
      });

      it('is not stuck without a network: only waiting helps then', () => {
        const win = new FakeWindow(false);
        const { connection, tell } = follow(win);
        tell(false);
        vi.advanceTimersByTime(60_000);
        expect(stuck(connection)).toBe(false);

        win.network(true);
        vi.advanceTimersByTime(29_999);
        expect(stuck(connection)).toBe(false);
        vi.advanceTimersByTime(1);
        expect(stuck(connection)).toBe(true);
        win.network(false);
        expect(stuck(connection)).toBe(false);
      });
    });

    it('connects again when the learner comes back to the app', () => {
      const win = new FakeWindow();
      const { connection, tell, reconnect } = follow(win);
      win.show('hidden');
      win.show('visible');
      tell(true);
      win.show('hidden');
      win.show('visible');
      expect(reconnect).not.toHaveBeenCalled();

      win.show('hidden');
      tell(false);
      vi.advanceTimersByTime(1_500);
      expect(reconnect).not.toHaveBeenCalled();
      win.show('visible');
      expect(reconnect).toHaveBeenCalledOnce();
      // The new try gets the time of a short drop.
      vi.advanceTimersByTime(1_500);
      expect(online(connection)).toBe(true);
      vi.advanceTimersByTime(500);
      expect(online(connection)).toBe(false);
    });

    it('goes back to the browser’s word when the server is not followed any more', () => {
      const win = new FakeWindow();
      const { connection, tell, stop, stopped } = follow(win);
      tell(false);
      vi.advanceTimersByTime(2_000);
      expect(online(connection)).toBe(false);

      stop();
      expect(stopped).toHaveBeenCalledOnce();
      expect(online(connection)).toBe(true);
      vi.advanceTimersByTime(60_000);
      expect(online(connection)).toBe(true);
    });
  });
});
