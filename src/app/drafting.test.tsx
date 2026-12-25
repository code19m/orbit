// A .tsx test so it runs with Solid's browser build, as the app does (see prefs.test.tsx).
import { createRoot, createSignal, flush } from 'solid-js';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import { claimDraft } from '~/data/drafts';
import type { Item } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import { NEW_DRAFT } from '~/domain/draft';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import type { DevicePrefs } from '~/platform';
import { NOW } from '~/test/cards';
import { noCopies } from '~/test/device';
import { noVoice } from '~/test/voice';
import { startDrafting } from './drafting';
import type { SignedInServices } from './services';

// A refused claim: the worker waits and drafts nothing, which is all this test needs.
vi.mock('~/data/drafts', () => ({
  claimDraft: vi.fn(async () => null),
  completeDraft: vi.fn(),
  failDraft: vi.fn(),
}));

const ITEM = {
  id: 'i1',
  kind: null,
  lang: 'en',
  text: 'meticulous',
  source: 'text',
  context: {},
  topicIds: [],
  status: 'inbox',
  draft: NEW_DRAFT,
  content: null,
  contentVersion: 1,
  level: null,
  parentId: null,
  siblingKey: 'i1',
  createdAt: NOW,
  updatedAt: NOW,
  approvedAt: null,
} as Item;

/** Drafts for an Inbox with one item. `sent` is whether the server has it. */
function setup(sent: () => Promise<boolean>) {
  const [online, setOnline] = createSignal(false);
  const store = { uid: 'u1' } as UserStore;
  const app: SignedInServices = {
    account: () => ({ uid: 'u1', name: 'Kim', email: null, photoUrl: null }),
    store,
    copies: noCopies(),
    now: () => NOW,
    clock: () => NOW,
    online,
    prefs: {} as DevicePrefs,
    ai: {} as AiClient,
    voice: noVoice,
    settings: () => DEFAULT_SETTINGS,
    topics: () => [],
    inbox: () => [ITEM],
    practice: {} as SignedInServices['practice'],
    synced: () => true,
    whenSynced: () => true,
    keeps: () => true,
    save: async () => true,
    saves: { unsaved: () => 0, failing: () => false, sent },
    signOut: async () => {},
    showTheme: () => {},
  };
  const dispose = createRoot((dispose) => {
    startDrafting(app);
    return dispose;
  });
  onTestFinished(dispose);
  flush();
  return {
    claimed: [store, 'i1', expect.any(String), app.now],
    connect: async () => {
      setOnline(true);
      flush();
      await new Promise((done) => setTimeout(done));
    },
  };
}

beforeEach(() => {
  vi.mocked(claimDraft).mockClear();
});

describe('startDrafting', () => {
  it('starts a waiting draft when the connection returns', async () => {
    const { claimed, connect } = setup(async () => true);
    expect(claimDraft).not.toHaveBeenCalled();
    await connect();
    expect(claimDraft).toHaveBeenCalledExactlyOnceWith(...claimed);
  });

  it('claims a capture as soon as the server has it', async () => {
    let answer = (_sent: boolean) => {};
    const { claimed, connect } = setup(
      () =>
        new Promise((done) => {
          answer = done;
        }),
    );
    await connect();
    expect(claimDraft).not.toHaveBeenCalled();
    answer(true);
    await vi.waitFor(() => expect(claimDraft).toHaveBeenCalledExactlyOnceWith(...claimed));
  });

  it('leaves an item alone that the server refused', async () => {
    const { connect } = setup(async () => false);
    await connect();
    expect(claimDraft).not.toHaveBeenCalled();
  });
});
