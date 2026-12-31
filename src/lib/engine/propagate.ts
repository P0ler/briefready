import type { Decision, Dependency, ProjectState } from '@/lib/contracts';
import { refreshSpecStatus } from './shared';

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
export function propagateDependencies(state: ProjectState, previous?: ProjectState): ProjectState {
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
  return { ...state, decisions, items: refreshSpecStatus(items, decisions) };
}

export function prioritizeDecisions(decisions: Decision[]): Decision[] {
  const rank = { 'quote-blocking': 0, 'effort-shaping': 1, detail: 2 } as const;
  return [...decisions].sort((a, b) => rank[a.impact] - rank[b.impact]);
}
