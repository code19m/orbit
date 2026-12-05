import * as v from 'valibot';
import {
  CONTENT_SCHEMAS,
  type GrammarContent,
  ProposalSchema,
  type QuestionContent,
  type VocabContent,
} from '~/domain/content';
import { DRAFT_STATES } from '~/domain/draft';
import {
  CAPTURE_SOURCES,
  EXERCISES,
  ITEM_KINDS,
  ITEM_STATUSES,
  LEVELS,
  LIMITS,
  TEMPLATES,
} from '~/domain/model';
import { ScheduleSchema } from '~/domain/scheduler';
import type { SessionCard } from '~/domain/session';

/**
 * The stored shape of each document (architecture.md §3), checked on every read after
 * timestamps are turned into dates. A damaged optional part falls back (a bad proposal reads
 * as none), so one bad field does not hide the whole item. firestore.rules checks the same
 * shapes on every write.
 */

const id = v.pipe(v.string(), v.nonEmpty());
const count = v.pipe(v.number(), v.integer(), v.minValue(0));

/** Topic ids. A damaged id is dropped, so the item or card still shows in lists. */
const topicIds = v.pipe(
  v.array(v.unknown()),
  v.transform((ids) => ids.filter((topic): topic is string => v.is(id, topic))),
);

/** The background draft (architecture.md §5); its rules live in domain/draft.ts. */
export const DraftSchema = v.object({
  state: v.picklist(DRAFT_STATES),
  claimId: v.nullable(v.string()),
  leaseUntil: v.nullable(v.date()),
  retryAt: v.nullable(v.date()),
  attempts: count,
  revision: count,
  error: v.nullable(v.string()),
  proposal: v.fallback(v.nullable(ProposalSchema), null),
  model: v.nullable(v.string()),
  promptVersion: v.nullable(v.number()),
  generatedAt: v.nullable(v.date()),
});

const ItemFieldsSchema = v.object({
  /** Null in the Inbox until the learner or the approved draft sets it. */
  kind: v.nullable(v.picklist(ITEM_KINDS)),
  lang: v.string(),
  text: v.pipe(v.string(), v.maxLength(LIMITS.itemText)),
  source: v.picklist(CAPTURE_SOURCES),
  context: v.object({
    sentence: v.optional(v.string()),
    source: v.optional(v.string()),
  }),
  topicIds,
  status: v.picklist(ITEM_STATUSES),
  draft: DraftSchema,
  content: v.unknown(),
  contentVersion: count,
  level: v.nullable(v.picklist(LEVELS)),
  parentId: v.nullable(id),
  siblingKey: id,
  createdAt: v.date(),
  updatedAt: v.date(),
  approvedAt: v.nullable(v.date()),
});

type ItemFields = Omit<v.InferOutput<typeof ItemFieldsSchema>, 'kind' | 'content'>;

/** Approved content, typed by kind. */
export type KindContent =
  | { kind: 'vocab'; content: VocabContent }
  | { kind: 'grammar'; content: GrammarContent }
  | { kind: 'question'; content: QuestionContent };

/**
 * An item. `content` is null in the Inbox, and also when stored content no longer matches its
 * schema. Such an item still shows instead of disappearing: in the Inbox with "Draft again",
 * and once approved with a plain notice that its content cannot be shown.
 */
export type Item = ItemFields & { id: string } & (
    | KindContent
    | { kind: (typeof ITEM_KINDS)[number] | null; content: null }
  );

/** An item's content with its kind; null in the Inbox, and when stored content cannot be read. */
export function itemContent(item: Item): KindContent | null {
  switch (item.kind) {
    case 'vocab':
      return item.content ? { kind: 'vocab', content: item.content } : null;
    case 'grammar':
      return item.content ? { kind: 'grammar', content: item.content } : null;
    case 'question':
      return item.content ? { kind: 'question', content: item.content } : null;
    default:
      return null;
  }
}

export function parseItem(itemId: string, data: unknown): Item | null {
  const fields = v.safeParse(ItemFieldsSchema, data);
  if (!fields.success) return null;
  const { kind, content, ...rest } = fields.output;
  if (kind !== null && content !== null && content !== undefined) {
    const parsed = v.safeParse(CONTENT_SCHEMAS[kind], content);
    if (parsed.success) return { ...rest, id: itemId, kind, content: parsed.output } as Item;
  }
  return { ...rest, id: itemId, kind, content: null };
}

export const CardFieldsSchema = v.object({
  itemId: id,
  template: v.picklist(TEMPLATES),
  kind: v.picklist(ITEM_KINDS),
  siblingKey: id,
  topicIds,
  suspended: v.boolean(),
  /** The memory target the card's last review used (learning-model.md §4). */
  retention: v.pipe(v.number(), v.minValue(0), v.maxValue(1)),
  /** Index of the next example or prompt (encoding variability). */
  rotation: count,
  fsrs: ScheduleSchema,
  /** When the card was created, at approval; new cards are introduced in this order. */
  createdAt: v.date(),
});

export type Card = v.InferOutput<typeof CardFieldsSchema> & { id: string };

export function parseCard(cardId: string, data: unknown): Card | null {
  const fields = v.safeParse(CardFieldsSchema, data);
  return fields.success ? { ...fields.output, id: cardId } : null;
}

/** The view of a card that session planning needs. */
export function toSessionCard(card: Card): SessionCard {
  return {
    id: card.id,
    kind: card.kind,
    template: card.template,
    siblingKey: card.siblingKey,
    topicIds: card.topicIds,
    suspended: card.suspended,
    schedule: card.fsrs,
    approvedAt: card.createdAt,
  };
}

export const DEVICES = ['mobile', 'desktop'] as const;
export type Device = (typeof DEVICES)[number];

export const ReviewFieldsSchema = v.object({
  cardId: id,
  itemId: id,
  rating: v.picklist([1, 3]),
  exercise: v.picklist(EXERCISES),
  reviewedAt: v.date(),
  elapsedMs: count,
  before: v.object({ s: v.number(), d: v.number(), r: v.number() }),
  sessionId: id,
  device: v.picklist(DEVICES),
});

export type Review = v.InferOutput<typeof ReviewFieldsSchema> & { id: string };

export function parseReview(reviewId: string, data: unknown): Review | null {
  const fields = v.safeParse(ReviewFieldsSchema, data);
  return fields.success ? { ...fields.output, id: reviewId } : null;
}

const TopicFieldsSchema = v.object({
  name: v.pipe(v.string(), v.nonEmpty(), v.maxLength(LIMITS.topicName)),
  createdAt: v.date(),
});

export type Topic = v.InferOutput<typeof TopicFieldsSchema> & { id: string };

export function parseTopic(topicId: string, data: unknown): Topic | null {
  const fields = v.safeParse(TopicFieldsSchema, data);
  return fields.success ? { ...fields.output, id: topicId } : null;
}
