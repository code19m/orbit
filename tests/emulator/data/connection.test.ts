import { disableNetwork, enableNetwork } from 'firebase/firestore';
import { expect, it, vi } from 'vitest';
import { firestoreServer } from '~/data/connection';
import { useStore } from './store';

const { store } = useStore();

it('tells when Firestore reaches its server, loses it, and reaches it again', async () => {
  const told: boolean[] = [];
  const stop = firestoreServer(store()).follow((reached) => told.push(reached));
  await vi.waitFor(() => expect(told.at(-1)).toBe(true));

  await disableNetwork(store().db);
  await vi.waitFor(() => expect(told.at(-1)).toBe(false));

  await enableNetwork(store().db);
  await vi.waitFor(() => expect(told.at(-1)).toBe(true));

  stop();
  const before = told.length;
  await disableNetwork(store().db);
  await enableNetwork(store().db);
  expect(told).toHaveLength(before);
});

it('does not count a server that refuses this learner as reached', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  const told: boolean[] = [];
  const stranger = { ...store(), uid: 'bob' };
  const stop = firestoreServer(stranger).follow((reached) => told.push(reached));
  await vi.waitFor(() => expect(consoleError).toHaveBeenCalled());
  expect(told.every((reached) => !reached)).toBe(true);
  stop();
  consoleError.mockRestore();
});

it('connects again when asked, also after the network was switched off', async () => {
  const server = firestoreServer(store());
  const told: boolean[] = [];
  const stop = server.follow((reached) => told.push(reached));
  await vi.waitFor(() => expect(told.at(-1)).toBe(true));
  await disableNetwork(store().db);
  await vi.waitFor(() => expect(told.at(-1)).toBe(false));

  server.reconnect();
  await vi.waitFor(() => expect(told.at(-1)).toBe(true));
  stop();
});
