import { describe, expect, it } from 'vitest';
import { categoryOf } from '@/features/workspace/selectors';
import { exampleState } from '@/features/workspace/example';

describe('categoryOf', () => {
  const state = exampleState();
  const item = state.items.find((i) => i.commitment === 'confirmed')!;
  const flagged = { ...state, reviewFlags: [{ id: 'f', itemId: item.id, reason: 'x', status: 'open' as const }] };

  it('holds a flagged point as unclear until it is reviewed', () => {
    expect(categoryOf(flagged, item)).toBe('unclear');
  });
  it('keeps a reviewed point confirmed while a change to it waits', () => {
    expect(categoryOf(flagged, { ...item, reviewStatus: 'reviewed' })).toBe('confirmed');
  });
});

