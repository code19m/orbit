// A .tsx test so it runs with Solid's browser build, as the app does (see prefs.test.tsx).
import { createRoot, createSignal, flush } from 'solid-js';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { AiClient } from '~/ai/client';
import { claimDraft } from '~/data/drafts';
import type { Item } from '~/data/schemas';
import type { UserStore } from '~/data/store';
import { NEW_DRAFT } from '~/domain/draft';
import { DEFAULT_SETTINGS } from '~/domain/settings';
import type { AppServices } from '~/features/context';
import type { DevicePrefs } from '~/platform';
import { NOW } from '~/test/cards';
import { noCopies } from '~/test/device';
import { startDrafting } from './drafting';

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

describe('startDrafting', () => {
  it('starts a waiting draft when the connection returns', () => {
    const [online, setOnline] = createSignal(false);
    const store = { uid: 'u1' } as UserStore;
    const app: AppServices = {
      account: () => ({ uid: 'u1', name: 'Kim', email: null, photoUrl: null }),
      store,
      copies: noCopies(),
      now: () => NOW,
      clock: () => NOW,
      online,
      prefs: {} as DevicePrefs,
      ai: {} as AiClient,
      settings: () => DEFAULT_SETTINGS,
      topics: () => [],
      inbox: () => [ITEM],
      practice: {} as AppServices['practice'],
      synced: () => true,
      whenSynced: () => true,
      save: async () => true,
      signOut: async () => {},
      showTheme: () => {},
    };
    const dispose = createRoot((dispose) => {
      startDrafting(app);
      return dispose;
    });
    onTestFinished(dispose);
    flush();
    expect(claimDraft).not.toHaveBeenCalled();

    setOnline(true);
    flush();
    expect(claimDraft).toHaveBeenCalledWith(store, 'i1', expect.any(String), app.now);
  });
});
