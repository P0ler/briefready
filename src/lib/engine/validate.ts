import { ProjectState } from '@/lib/contracts';
import { propagateDependencies } from './propagate';
import { hedged, isValidEvidence, type Result } from './shared';

/** Each node is walked once: a file can hold a very dense rule graph. */
function hasCycle(state: ProjectState): boolean {
  const edges = new Map<string, string[]>();
  for (const d of state.dependencies) {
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

/** For state from outside (storage, a file, a request body). Bad evidence is quarantined, not trusted. */
export function validateProjectState(input: unknown): Result<ProjectState> {
  const parsed = ProjectState.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'This is not a BriefReady project.' };
  const state = parsed.data;
  const unique = (list: { id: string }[]) => new Set(list.map((x) => x.id)).size === list.length;
  if (![state.sources, state.items, state.decisions, state.dependencies, state.recommendations].every(unique)) {
    return { ok: false, error: 'The project has duplicate IDs.' };
  }
  const decisionIds = new Set(state.decisions.map((d) => d.id));
  const targetIds = new Set([...decisionIds, ...state.items.map((i) => i.id)]);
  if (state.dependencies.some((d) => !decisionIds.has(d.triggerDecisionId) || d.effects.some((e) => !targetIds.has(e.targetId))) || hasCycle(state)) {
    return { ok: false, error: 'The project has broken dependency rules.' };
  }

  const valid = (e: ProjectState['items'][number]['evidence'][number]) => isValidEvidence(e, state.sources);
  const flags = [...state.reviewFlags];
  const flagIds = new Set(flags.map((f) => f.id));
  const items = state.items.map((item) => {
    const linkedDecisionIds = item.linkedDecisionIds.filter((id) => decisionIds.has(id));
    const evidence = item.evidence.filter(valid);
    const unproven = item.commitment !== 'tentative' && evidence.length === 0;
    // Hedged wording stays tentative unless the freelancer resolved its flag.
    const accepted = state.reviewFlags.some((f) => f.itemId === item.id && f.status === 'resolved');
    const unaccepted = item.commitment !== 'tentative' && !accepted && evidence.some((e) => hedged(e, state.sources));
    if (evidence.length === item.evidence.length && !unproven && !unaccepted) return { ...item, linkedDecisionIds };
    let n = flags.length + 1;
    while (flagIds.has(`import-${n}`)) n++;
    flagIds.add(`import-${n}`);
    flags.push({ id: `import-${n}`, itemId: item.id, reason: 'Imported quote could not be trusted. Check this point.', status: 'open' });
    return { ...item, linkedDecisionIds, evidence, commitment: 'tentative' as const, reviewStatus: 'pending' as const };
  });
  // Over the limit, drop finished flags first. Dropping one can only make a point less trusted.
  while (flags.length > 300) {
    const done = flags.findIndex((f) => f.status === 'resolved');
    flags.splice(done === -1 ? 0 : done, 1);
  }

  const live = new Set(state.items.filter((i) => i.lifecycle !== 'superseded').map((i) => i.id));
  const decisions = state.decisions.map((d): ProjectState['decisions'][number] => {
    const base = { ...d, linkedItemIds: d.linkedItemIds.filter((id) => live.has(id)), evidence: d.evidence.filter(valid) };
    const trusted = d.answer && d.answer.evidence.every(valid);
    const answer = trusted
      ? { ...d.answer!, optionId: d.options.some((o) => o.id === d.answer!.optionId) ? d.answer!.optionId : null }
      : null;
    // An answer and the "resolved" status only ever come together.
    const status = d.status === 'deactivated' ? d.status : answer && d.status === 'resolved' ? 'resolved' : 'open';
    return { ...base, status, answer: status === 'open' ? null : answer };
  });
  return { ok: true, value: propagateDependencies({ ...state, items, decisions, reviewFlags: flags }) };
}
