import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VOCAB } from '~/test/content';
import { memoryDevice } from '~/test/device';
import { item } from '~/test/items';
import { readItems } from './items';
import { createPracticeItems } from './practice-items';
import type { UserStore } from './store';

vi.mock('./items', () => ({ readItems: vi.fn() }));

const STORE = { uid: 'u1' } as UserStore;
const word = (id: string) => item(id, { kind: 'vocab', content: VOCAB });
const numbered = (count: number) => Array.from({ length: count }, (_, index) => `item ${index}`);

let values: Map<string, unknown>;
/** The items as a new visit on this device finds them. */
const open = () => createPracticeItems(STORE, memoryDevice(values));
const keptIds = async (items = open()) => [...(await items.kept()).keys()];
/** The ids of each read from the server. */
const reads = () => vi.mocked(readItems).mock.calls.map(([, ids]) => ids);

beforeEach(() => {
  values = new Map();
  vi.mocked(readItems)
    .mockReset()
    .mockImplementation(async (_store, ids) => ids.filter((id) => id !== 'gone').map(word));
});

describe('createPracticeItems', () => {
  it('keeps what it reads for the next visit', async () => {
    const items = open();
    expect(await items.read(['a', 'gone', 'b'])).toEqual([word('a'), word('b')]);
    await vi.waitFor(async () => expect(await keptIds()).toEqual(['a', 'b']));
    expect((await items.kept()).get('a')).toEqual(word('a'));
  });

  it('keeps the items read last', async () => {
    const items = open();
    const ids = numbered(100);
    await items.read(ids);
    await items.read(['item 0', 'new']);
    const left = [...ids.slice(2), 'item 0', 'new'];
    await vi.waitFor(async () => expect(await keptIds()).toEqual(left));
  });

  it('reads ahead only what the device does not keep, and once', async () => {
    await open().read(['a']);
    await vi.waitFor(async () => expect(await keptIds()).toEqual(['a']));

    const items = open();
    await Promise.all([items.prepare(['a', 'b']), items.prepare(['b', 'c'])]);
    await items.prepare(['a', 'b', 'c']);
    expect(reads()).toEqual([['a'], ['b'], ['c']]);
  });

  it('reads ahead again an item that made room for others', async () => {
    const items = open();
    await items.prepare(numbered(100));
    await vi.waitFor(async () => expect(await keptIds(items)).toHaveLength(100));
    await items.prepare(['new']);
    await vi.waitFor(async () => expect(await keptIds(items)).toContain('new'));
    await items.prepare(['item 0', 'item 1']);
    expect(reads().at(-1)).toEqual(['item 0']);
  });

  it('reads ahead again after a read that failed', async () => {
    vi.mocked(readItems).mockRejectedValueOnce(new Error('Offline.'));
    const items = open();
    await items.prepare(['a']);
    await items.prepare(['a']);
    expect(reads()).toEqual([['a'], ['a']]);
  });

  it('keeps nothing once it is stopped, as when the learner signs out', async () => {
    const items = open();
    const reading = items.read(['a']);
    items.stop();
    await reading;
    await items.prepare(['b']);
    expect(reads()).toEqual([['a']]);
    expect(await keptIds()).toEqual([]);
  });

  it('starts empty when what is stored cannot be read', async () => {
    values.set('u1/practice', [{ id: 'a' }]);
    expect(await keptIds()).toEqual([]);
  });
});
