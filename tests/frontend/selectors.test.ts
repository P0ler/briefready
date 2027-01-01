import { describe, expect, it } from 'vitest';
import { categoryOf, formatRevisionSummary } from '@/features/workspace/selectors';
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

describe('formatRevisionSummary', () => {
  const state = exampleState();
  const item = state.items[0]!;

  it('preserves already readable summaries unchanged', () => {
    expect(
      formatRevisionSummary('Resolved decision "Launch timeline".', [])
    ).toBe('Resolved decision "Launch timeline".');
    expect(
      formatRevisionSummary('Initial project state created from source.', [])
    ).toBe('Initial project state created from source.');
  });

  it('replaces legacy proposal UUID summaries using structured changes', () => {
    const out = formatRevisionSummary(
      'Applied proposal 123e4567-e89b-12d3-a456-426614174000.',
      [
        { type: 'add_item', item },
        {
          type: 'resolve_review_flag',
          flagId: 'flag_1',
          previousStatus: 'open',
          nextStatus: 'resolved',
        },
      ]
    );
    expect(out).toBe('Added 1 requirement, resolved 1 review note.');
  });

  it('never invents counts when legacy technical summary has no structured changes', () => {
    expect(
      formatRevisionSummary(
        'Applied proposal prop_abc123 from source src_xyz789.',
        []
      )
    ).toBe('Updated project state.');
  });
});

