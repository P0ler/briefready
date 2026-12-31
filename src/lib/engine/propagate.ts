import type { Decision, Dependency, EngineResult, ProjectState, StateChange } from '@/lib/contracts';
import { fail, ok } from './shared';

/** Each node is walked once: a file can hold a very dense rule graph. */
export function hasCycle(dependencies: Dependency[]): boolean {
  const edges = new Map<string, string[]>();
  for (const d of dependencies) {
    edges.set(d.triggerDecisionId, [...(edges.get(d.triggerDecisionId) ?? []), ...d.effects.map((e) => e.targetId)]);
  }
  const done = new Set<string>();
  const path = new Set<string>();
  const visit = (id: string): boolean => {
    if (path.has(id)) return true;
    if (done.has(id)) return false;
    path.add(id);
    if ((edges.get(id) ?? []).some(visit)) return true;
    path.delete(id);
    done.add(id);
    return false;
  };
  return [...edges.keys()].some(visit);
}

/** Null when every rule points at real records and no rule loops. */
export function dependencyError(state: ProjectState) {
  const decisions = new Set(state.decisions.map((d) => d.id));
  const items = new Set(state.items.map((i) => i.id));
  const broken = state.dependencies.some(
    (d) => !decisions.has(d.triggerDecisionId) || d.effects.some((e) => !(e.targetType === 'item' ? items : decisions).has(e.targetId)),
  );
  if (broken) return fail('INVALID_REFERENCE', 'The project has broken dependency rules.');
  return hasCycle(state.dependencies) ? fail('DEPENDENCY_CYCLE', 'The project has dependency rules that loop.') : null;
}

/** Only a resolved decision satisfies a condition, for "not-equals" too. */
function satisfied(dependency: Dependency, decisions: Decision[]): boolean {
  const trigger = decisions.find((d) => d.id === dependency.triggerDecisionId);
  if (trigger?.status !== 'resolved' || !trigger.answer) return false;
  const equal = trigger.answer.optionId === dependency.condition.optionId;
  return dependency.condition.operator === 'equals' ? equal : !equal;
}

/**
 * Recomputes which decisions and items apply, from the baseline and the current answers.
 * Baseline: a target that some dependency can "activate" starts off; everything else starts on.
 * If one satisfied rule activates a target and another deactivates it, deactivate wins.
 * `previous` is the state before this change, used to reopen answers when a condition newly holds.
 */
export function propagate(state: ProjectState, previous?: ProjectState): ProjectState {
  const effectsOf = (list: Dependency[]) => list.flatMap((d) => d.effects);
  const startsOff = new Set(effectsOf(state.dependencies).filter((e) => e.action === 'activate').map((e) => e.targetId));
  let decisions = state.decisions;
  let off = new Set<string>();

  // Deactivating a trigger can stop its own rules, so repeat until nothing moves.
  const settle = () => {
    for (let pass = 0; pass <= state.decisions.length; pass++) {
      const fired = effectsOf(state.dependencies.filter((d) => satisfied(d, decisions)));
      const activated = new Set(fired.filter((e) => e.action === 'activate').map((e) => e.targetId));
      off = new Set([...startsOff].filter((target) => !activated.has(target)));
      for (const effect of fired) if (effect.action === 'deactivate') off.add(effect.targetId);
      const next = decisions.map((d): Decision => {
        const status = off.has(d.id) ? 'deactivated' : d.status === 'deactivated' ? (d.answer ? 'resolved' : 'open') : d.status;
        return status === d.status ? d : { ...d, status };
      });
      const moved = next.some((d, i) => d !== decisions[i]);
      decisions = next;
      if (!moved) break;
    }
  };
  settle();

  if (previous) {
    const reopen = new Set(
      effectsOf(state.dependencies.filter((d) => satisfied(d, decisions) && !satisfied(d, previous.decisions)))
        .filter((e) => e.action === 'reopen')
        .map((e) => e.targetId),
    );
    decisions = decisions.map((d) => (reopen.has(d.id) && d.status === 'resolved' ? { ...d, status: 'open', answer: null } : d));
    settle(); // A reopened question no longer fires its own rules.
  }

  const items = state.items.map((item) => {
    if (item.lifecycle === 'superseded') return item;
    const lifecycle: typeof item.lifecycle = off.has(item.id) ? 'inactive' : 'active';
    return item.lifecycle === lifecycle ? item : { ...item, lifecycle };
  });
  // An open question makes its points under-specified; closing the last one makes them actionable.
  const asked = (list: Decision[], id: string) => list.some((d) => d.status === 'open' && d.linkedItemIds.includes(id));
  const specified = items.map((item) => {
    const specStatus = asked(decisions, item.id) ? 'under-specified' : previous && asked(previous.decisions, item.id) ? 'actionable' : item.specStatus;
    return item.specStatus === specStatus ? item : { ...item, specStatus };
  });
  return { ...state, decisions, items: specified };
}

export const propagateDependencies = (project: ProjectState): EngineResult<ProjectState> => dependencyError(project) ?? ok(propagate(project));

/** One successful transaction: one revision, one version step, then the rules run. */
export function commit(
  state: ProjectState,
  next: Partial<ProjectState>,
  change: { changes: StateChange[]; summary: string; sourceId?: string; now: string; revisionId: string },
): EngineResult<ProjectState> {
  if (state.revisions.some((r) => r.id === change.revisionId)) return fail('DUPLICATE_ID', 'A revision with this ID already exists.');
  const revision = { id: change.revisionId, sourceId: change.sourceId ?? null, createdAt: change.now, summary: change.summary, changes: change.changes };
  return ok(propagate({ ...state, ...next, version: state.version + 1, updatedAt: change.now, revisions: [...state.revisions, revision] }, state));
}

export function prioritizeDecisions(decisions: readonly Decision[]): Decision[] {
  const rank = { 'quote-blocking': 0, 'effort-shaping': 1, detail: 2 } as const;
  return [...decisions].sort((a, b) => rank[a.impact] - rank[b.impact]);
}
