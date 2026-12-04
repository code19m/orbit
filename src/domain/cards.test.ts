import { describe, expect, it } from 'vitest';
import { cardChanges, retentionFor, templatesFor } from './cards';

describe('templatesFor', () => {
  it.each([
    ['vocab', 'recognize', ['recognize']],
    ['vocab', 'master', ['recognize', 'recall']],
    ['grammar', 'recognize', ['apply']],
    ['grammar', 'master', ['apply']],
    ['question', 'recognize', ['answer']],
    ['question', 'master', ['answer']],
  ] as const)('%s at %s has %j', (kind, level, templates) => {
    expect(templatesFor(kind, level)).toEqual(templates);
  });
});

describe('retentionFor', () => {
  it('reads the target for the level', () => {
    const retention = { recognize: 0.85, master: 0.92 };
    expect(retentionFor('recognize', retention)).toBe(0.85);
    expect(retentionFor('master', retention)).toBe(0.92);
  });
});

describe('cardChanges', () => {
  it('creates every card on approval', () => {
    expect(cardChanges('vocab', 'master', true, [])).toEqual({
      create: ['recognize', 'recall'],
      suspend: [],
      resume: [],
    });
  });

  it('suspends the recall card when Master becomes Recognize', () => {
    const existing = [
      { template: 'recognize', suspended: false },
      { template: 'recall', suspended: false },
    ] as const;
    expect(cardChanges('vocab', 'recognize', true, existing)).toEqual({
      create: [],
      suspend: ['recall'],
      resume: [],
    });
  });

  it('resumes a suspended recall card instead of creating a new one', () => {
    const existing = [
      { template: 'recognize', suspended: false },
      { template: 'recall', suspended: true },
    ] as const;
    expect(cardChanges('vocab', 'master', true, existing)).toEqual({
      create: [],
      suspend: [],
      resume: ['recall'],
    });
  });

  it('suspends every card when the item is archived, and resumes them on restore', () => {
    const active = [{ template: 'answer', suspended: false }] as const;
    expect(cardChanges('question', 'master', false, active).suspend).toEqual(['answer']);
    const archived = [{ template: 'answer', suspended: true }] as const;
    expect(cardChanges('question', 'master', true, archived).resume).toEqual(['answer']);
  });
});
