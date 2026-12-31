import type { Decision, Item, ProjectState, StateChange } from '@/lib/contracts';
import { propagateDependencies } from './propagate';
import { chooseOption, clip, commit, sameEvidence } from './shared';

// Every manual change goes through one of these. Each returns a new state, or the same one if nothing applies.

const live = (state: ProjectState, id: string) => state.items.find((i) => i.id === id && i.lifecycle !== 'superseded');

/** One revision for the point and any questions that change with it. */
function updateItem(state: ProjectState, id: string, patch: Partial<Item>, summary: string, now: string, decisions = state.decisions): ProjectState {
  const before = live(state, id);
  if (!before) return state;
  const after: Item = { ...before, ...patch };
  const items = state.items.map((i) => (i.id === id ? after : i));
  const resolves = after.reviewStatus === 'reviewed' && state.reviewFlags.some((f) => f.itemId === id && f.status === 'open');
  const reviewFlags = resolves ? state.reviewFlags.map((f) => (f.itemId === id ? { ...f, status: 'resolved' as const } : f)) : state.reviewFlags;
  const questions = decisions.flatMap((d): StateChange[] => {
    const old = state.decisions.find((x) => x.id === d.id);
    return old && old !== d ? [{ op: 'update-decision', targetId: d.id, before: old, after: d }] : [];
  });
  if (!resolves && !questions.length && JSON.stringify(before) === JSON.stringify(after)) return state;
  const changes: StateChange[] = [{ op: 'update-item', targetId: id, before, after }, ...questions.slice(0, 99)];
  const next = commit(state, { items, decisions, reviewFlags }, { changes, summary, sourceId: null, now });
  return propagateDependencies(next, state);
}

export const acceptItem = (state: ProjectState, id: string, now: string) =>
  updateItem(state, id, { reviewStatus: 'reviewed' }, 'Accepted a point', now);

/** Accepts every pending point that has no open flag. */
export function acceptAll(state: ProjectState, now: string): ProjectState {
  return state.items
    .filter((i) => i.lifecycle === 'active' && i.reviewStatus === 'pending' && !state.reviewFlags.some((f) => f.itemId === i.id && f.status === 'open'))
    .reduce((next, item) => acceptItem(next, item.id, now), state);
}

/** A tentative point can be marked confirmed only when the client's own words are behind it. */
export function confirmItem(state: ProjectState, id: string, now: string): ProjectState {
  const item = live(state, id);
  if (item?.commitment !== 'tentative' || !item.evidence.length) return state;
  // My own wording must not choose an option on the client's behalf.
  const quotes = item.evidence.map((e) => e.quote);
  const own = item.provenance === 'builder-edited';
  const decisions = state.decisions.map((d): Decision => {
    if (d.status !== 'open' || !d.linkedItemIds.includes(id)) return d;
    const option = chooseOption(d, 'confirmed', null, ...(own ? quotes : [item.title, ...quotes]));
    const text = option?.label ?? (own ? clip(quotes[0]!) : item.title);
    return { ...d, status: 'resolved', answer: { optionId: option?.id ?? null, text, evidence: item.evidence } };
  });
  return updateItem(state, id, { commitment: 'confirmed', reviewStatus: 'reviewed' }, 'Marked a point confirmed', now, decisions);
}

export function editItem(state: ProjectState, id: string, title: string, now: string): ProjectState {
  const next = clip(title);
  if (!next || live(state, id)?.title === next) return state;
  return updateItem(state, id, { title: next, provenance: 'builder-edited' }, 'Edited wording', now);
}

/** The point is kept as superseded. Decisions that rested on it open again. */
export function removeItem(state: ProjectState, id: string, now: string): ProjectState {
  const item = live(state, id);
  if (!item) return state;
  const dropped = new Set<string>();
  const decisions = state.decisions.map((d): Decision => {
    if (!d.linkedItemIds.includes(id)) return d;
    const linkedItemIds = d.linkedItemIds.filter((x) => x !== id);
    // A question raised only for this point goes with it.
    if (d.id === `d-${id}` && !linkedItemIds.length && !state.dependencies.some((x) => x.triggerDecisionId === d.id || x.effects.some((e) => e.targetId === d.id))) {
      dropped.add(d.id);
    }
    const kept = state.items.filter((i) => i.lifecycle !== 'superseded' && linkedItemIds.includes(i.id)).flatMap((i) => i.evidence);
    const gone = item.evidence.filter((e) => !kept.some((k) => sameEvidence(k, e)));
    const stays = (e: Item['evidence'][number]) => !gone.some((g) => sameEvidence(g, e));
    const restsOnIt = !!d.answer?.evidence.length && !d.answer.evidence.every(stays);
    return {
      ...d,
      linkedItemIds,
      evidence: d.evidence.filter(stays),
      ...(restsOnIt ? { answer: null, status: d.status === 'deactivated' ? d.status : ('open' as const) } : {}),
    };
  });
  const next = updateItem(state, id, { lifecycle: 'superseded', reviewStatus: 'reviewed', linkedDecisionIds: [] }, 'Removed a point', now, decisions);
  return dropped.size ? { ...next, decisions: next.decisions.filter((d) => !dropped.has(d.id)) } : next;
}

/** The builder's own note. It is never treated as the client's confirmation. An empty text reopens. */
export function resolveDecision(state: ProjectState, id: string, input: { optionId: string | null; text: string }, now: string): ProjectState {
  const before = state.decisions.find((d) => d.id === id);
  if (!before || before.status === 'deactivated') return state;
  if (input.optionId && !before.options.some((o) => o.id === input.optionId)) return state;
  const text = clip(input.text);
  const after = text
    ? { ...before, status: 'resolved' as const, answer: { optionId: input.optionId, text, evidence: [] } }
    : { ...before, status: 'open' as const, answer: null };
  const decisions = state.decisions.map((d) => (d.id === id ? after : d));
  const change: StateChange = { op: 'update-decision', targetId: id, before, after };
  return propagateDependencies(commit(state, { decisions }, { changes: [change], summary: 'Answered a question', sourceId: null, now }), state);
}

export function setRecommendation(state: ProjectState, id: string, status: 'accepted' | 'dismissed', now: string): ProjectState {
  const before = state.recommendations.find((r) => r.id === id);
  if (!before || before.status === status) return state;
  const after = { ...before, status };
  const recommendations = state.recommendations.map((r) => (r.id === id ? after : r));
  return commit(state, { recommendations }, { changes: [{ op: 'update-recommendation', targetId: id, before, after }], summary: `Suggestion ${status}`, sourceId: null, now });
}
