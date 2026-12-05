import type { Item, KindContent } from '~/data/schemas';
import { NEW_DRAFT } from '~/domain/draft';
import { NOW } from './cards';

/** An active item with this content, for component and feature tests; its id is its text. */
export function item(id: string, content: KindContent, change: Partial<Item> = {}): Item {
  return {
    id,
    lang: 'en',
    text: id,
    source: 'text',
    context: {},
    topicIds: [],
    status: 'active',
    draft: NEW_DRAFT,
    contentVersion: 1,
    level: 'master',
    parentId: null,
    siblingKey: id,
    createdAt: NOW,
    updatedAt: NOW,
    approvedAt: NOW,
    ...content,
    ...change,
  } as Item;
}
