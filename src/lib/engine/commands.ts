import type { Decision, EngineResult, Item, ManualItemUpdateInput, ProjectState, ResolveDecisionInput, StateChange, UpdateRecommendationStatusInput } from '@/lib/contracts';
import { commit } from './propagate';
import { answerFrom, clip, decisionChanges, fail, hedged, isValidEvidence, mergeEvidence, ok, release, syncLinks } from './shared';

// Every manual change goes through one of these. Each makes one revision, or returns the same project if nothing changes.

export type ItemCommandInput = { project: ProjectState; itemId: string; now: string; revisionId: string };
export type DecisionCommandInput = { project: ProjectState; decisionId: string; now: string; revisionId: string };

function findLive(project: ProjectState, id: string): EngineResult<Item> {
  const item = project.items.find((i) => i.id === id);
  if (!item) return fail('NOT_FOUND', 'This point does not exist.');
  return item.lifecycle === 'superseded' ? fail('INVALID_TRANSITION', 'This point was already removed or replaced.') : ok(item);
}

/** Resolves the open flags on a point, with the history entries for it. */
function resolveFlags(project: ProjectState, itemId: string) {
  const open = project.reviewFlags.filter((f) => f.itemId === itemId && f.status === 'open');
  return {
    reviewFlags: open.length ? project.reviewFlags.map((f) => (open.includes(f) ? { ...f, status: 'resolved' as const } : f)) : project.reviewFlags,
    changes: open.map((f): StateChange => ({ type: 'resolve_review_flag', flagId: f.id, previousStatus: 'open', nextStatus: 'resolved' })),
  };
}

export function updateItemManually({ project, itemId, patch, now, revisionId }: ManualItemUpdateInput): EngineResult<ProjectState> {
  const found = findLive(project, itemId);
  if (!found.ok) return found;
  const before = found.value;
  const title = patch.title === undefined ? before.title : clip(patch.title);
  if (!title) return fail('INVALID_SCHEMA', 'A point needs a title.');
  const commitment = patch.commitment ?? before.commitment;
  const recommitted = commitment !== before.commitment;
  const firm = commitment !== 'tentative';
  // No matching quote, no Confirmed.
  if (recommitted && firm && !(before.evidence.length && before.evidence.every((e) => isValidEvidence(e, project.sources)))) {
    return fail('EVIDENCE_NOT_FOUND', 'Only a point with a client quote can be confirmed.');
  }
  const after: Item = {
    ...before,
    title,
    provenance: title === before.title ? before.provenance : 'builder-edited',
    description: patch.description ?? before.description,
    commitment,
    specStatus: patch.specStatus ?? before.specStatus,
    // Choosing "confirmed" on purpose is a review.
    reviewStatus: recommitted && firm ? 'reviewed' : (patch.reviewStatus ?? before.reviewStatus),
  };
  const items = project.items.map((i) => (i.id === itemId ? after : i));
  let { decisions } = project;
  if (recommitted && before.commitment !== 'tentative') decisions = release(decisions, before, project.items, false);
  if (recommitted && firm) {
    decisions = decisions.map((d): Decision => (d.status === 'open' && d.linkedItemIds.includes(itemId) ? { ...d, status: 'resolved', answer: answerFrom(d, after) } : d));
  }
  const flags = after.reviewStatus === 'reviewed' ? resolveFlags(project, itemId) : { reviewFlags: project.reviewFlags, changes: [] };
  const keys = (['title', 'provenance', 'description', 'commitment', 'specStatus', 'reviewStatus'] as const).filter((k) => before[k] !== after[k]);
  if (!keys.length && !flags.changes.length) return ok(project);
  const pick = (item: Item) => Object.fromEntries(keys.map((k) => [k, item[k]]));
  return commit(project, { items, decisions, reviewFlags: flags.reviewFlags }, {
    changes: [...(keys.length ? [{ type: 'update_item' as const, itemId, previous: pick(before), next: pick(after) }] : []), ...flags.changes, ...decisionChanges(project.decisions, decisions)],
    summary: recommitted ? `Marked a point ${commitment}` : title !== before.title ? 'Edited wording' : keys.includes('reviewStatus') ? 'Reviewed a point' : 'Updated a point',
    now, revisionId,
  });
}

/** A tentative point can be marked confirmed only when the client's own words are behind it. */
export function confirmItem({ project, itemId, now, revisionId }: ItemCommandInput): EngineResult<ProjectState> {
  const found = findLive(project, itemId);
  if (!found.ok) return found;
  if (found.value.commitment !== 'tentative') return fail('INVALID_TRANSITION', 'Only a tentative point can be confirmed.');
  return updateItemManually({ project, itemId, patch: { commitment: 'confirmed' }, now, revisionId });
}

/** The point is kept as superseded. Questions that rested on it open again. */
export function removeItem({ project, itemId, now, revisionId }: ItemCommandInput): EngineResult<ProjectState> {
  const found = findLive(project, itemId);
  if (!found.ok) return found;
  const item = found.value;
  const released = release(project.decisions, item, project.items, true);
  const ruled = new Set(project.dependencies.flatMap((d) => [d.triggerDecisionId, ...d.effects.map((e) => e.targetId)]));
  // A question raised only to confirm this point goes with it.
  const kept = released.filter((d) => !(item.linkedDecisionIds.includes(d.id) && d.id.startsWith('confirm_') && !d.linkedItemIds.length && !ruled.has(d.id)));
  const { items, decisions } = syncLinks(
    project.items.map((i): Item => (i.id === itemId ? { ...i, lifecycle: 'superseded', reviewStatus: 'reviewed', linkedDecisionIds: [] } : i)),
    kept,
  );
  const flags = resolveFlags(project, itemId);
  return commit(project, { items, decisions, reviewFlags: flags.reviewFlags }, {
    changes: [
      { type: 'supersede_item', itemId, supersededByItemId: null, previousLifecycle: item.lifecycle, nextLifecycle: 'superseded' },
      ...flags.changes,
      ...decisionChanges(project.decisions, decisions),
    ],
    summary: 'Removed a point', now, revisionId,
  });
}

function changeDecision(project: ProjectState, after: Decision, summary: string, now: string, revisionId: string) {
  const decisions = project.decisions.map((d) => (d.id === after.id ? after : d));
  return commit(project, { decisions }, { changes: decisionChanges(project.decisions, decisions), summary, now, revisionId });
}

/** With no evidence the answer is the builder's own note. It is never treated as the client's confirmation. */
export function resolveDecision({ project, decisionId, answer, now, revisionId }: ResolveDecisionInput): EngineResult<ProjectState> {
  const before = project.decisions.find((d) => d.id === decisionId);
  if (!before) return fail('NOT_FOUND', 'This question does not exist.');
  if (before.status === 'deactivated') return fail('INVALID_TRANSITION', 'This question does not apply right now.');
  if (answer.optionId && !before.options.some((o) => o.id === answer.optionId)) return fail('INVALID_REFERENCE', 'This is not one of the options.');
  const text = clip(answer.text);
  if (!text) return fail('INVALID_SCHEMA', 'An answer needs some text.');
  if (!answer.evidence.every((e) => isValidEvidence(e, project.sources))) return fail('EVIDENCE_NOT_FOUND', 'A quote does not match the client messages.');
  if (hedged(answer.evidence, project.sources)) return fail('INVALID_TRANSITION', 'Hedged wording cannot be agreed yet.');
  const after: Decision = { ...before, status: 'resolved', answer: { ...answer, text }, evidence: mergeEvidence(before.evidence, answer.evidence) };
  return changeDecision(project, after, 'Answered a question', now, revisionId);
}

export function reopenDecision({ project, decisionId, now, revisionId }: DecisionCommandInput): EngineResult<ProjectState> {
  const before = project.decisions.find((d) => d.id === decisionId);
  if (!before) return fail('NOT_FOUND', 'This question does not exist.');
  if (before.status !== 'resolved') return fail('INVALID_TRANSITION', 'Only an answered question can be reopened.');
  return changeDecision(project, { ...before, status: 'open', answer: null }, 'Reopened a question', now, revisionId);
}

export function updateRecommendationStatus({ project, recommendationId, status, now, revisionId }: UpdateRecommendationStatusInput): EngineResult<ProjectState> {
  const before = project.recommendations.find((r) => r.id === recommendationId);
  if (!before) return fail('NOT_FOUND', 'This suggestion does not exist.');
  if (before.status === status) return ok(project);
  const recommendations = project.recommendations.map((r) => (r.id === recommendationId ? { ...r, status } : r));
  const change: StateChange = { type: 'update_recommendation', recommendationId, previous: { status: before.status }, next: { status } };
  return commit(project, { recommendations }, { changes: [change], summary: `Suggestion ${status}`, now, revisionId });
}
