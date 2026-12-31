import type { Decision, Item, ProjectState, Source } from '@/lib/contracts';
import type { Category, Highlight } from '@/components/ui';

export const hasOpenFlag = (state: ProjectState, itemId: string) => state.reviewFlags.some((f) => f.itemId === itemId && f.status === 'open');

export function categoryOf(state: ProjectState, item: Item): Category {
  if (item.commitment === 'excluded') return 'excluded';
  // a flag on a point already reviewed (a change waiting for the client) does not undo the agreement
  return item.commitment === 'tentative' || (item.reviewStatus === 'pending' && hasOpenFlag(state, item.id)) ? 'unclear' : 'confirmed';
}

export const waitingChange = (state: ProjectState, itemId: string) =>
  state.decisions.find((d) => d.status === 'open' && d.pendingChange?.status === 'pending' && d.pendingChange.targetItemId === itemId);

export const activeItems = (state: ProjectState) => state.items.filter((i) => i.lifecycle === 'active');
export const missingDecisions = (state: ProjectState): Decision[] =>
  state.decisions.filter((d) => d.status === 'open' && d.origin === 'missing' && !d.linkedItemIds.length);
export const suggestions = (state: ProjectState) => state.recommendations.filter((r) => r.status === 'pending');
export const addedSuggestions = (state: ProjectState) => state.recommendations.filter((r) => r.status === 'accepted');

export function highlightsFor(state: ProjectState, source: Source): Highlight[] {
  return activeItems(state).flatMap((item) =>
    item.evidence
      .filter((e) => e.sourceId === source.id)
      .map((e) => ({ key: item.id, start: e.start, end: e.end, category: categoryOf(state, item), label: item.title })),
  );
}
