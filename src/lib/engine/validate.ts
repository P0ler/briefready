import { ProjectStateSchema, type Decision, type EngineResult, type Evidence, type ProjectState } from '@/lib/contracts';
import { dependencyError, propagate } from './propagate';
import { fail, hedged, idMaker, isValidEvidence, ok, syncLinks } from './shared';

/** For state from outside (storage, a file, a request body). Bad evidence is quarantined, not trusted. */
export function validateProjectState(input: ProjectState): EngineResult<ProjectState> {
  const parsed = ProjectStateSchema.safeParse(input);
  if (!parsed.success) return fail('INVALID_SCHEMA', 'This is not a BriefReady project.');
  const state = parsed.data;
  const distinct = (list: { id: string }[]) => new Set(list.map((x) => x.id)).size === list.length;
  const lists = [state.sources, [...state.items, ...state.decisions], state.dependencies, state.recommendations, state.revisions, state.reviewFlags];
  if (!lists.every(distinct)) return fail('DUPLICATE_ID', 'The project has duplicate IDs.');
  const broken = dependencyError(state);
  if (broken) return broken;

  const valid = (e: Evidence) => isValidEvidence(e, state.sources);
  const reviewFlags = [...state.reviewFlags];
  const flagId = idMaker(reviewFlags.map((f) => f.id));
  const warnings: string[] = [];
  const items = state.items.map((item) => {
    const evidence = item.evidence.filter(valid);
    const firm = item.commitment !== 'tentative';
    // Hedged wording stays tentative unless the builder resolved its flag.
    const accepted = state.reviewFlags.some((f) => f.itemId === item.id && f.status === 'resolved');
    const untrusted = evidence.length < item.evidence.length || (firm && (!evidence.length || (!accepted && hedged(evidence, state.sources))));
    if (!untrusted) return item;
    reviewFlags.push({ id: flagId('flag_import'), itemId: item.id, reason: 'Imported quote could not be trusted. Check this point.', status: 'open' });
    warnings.push(`Imported quote could not be trusted: ${item.title}`);
    return { ...item, evidence, commitment: 'tentative' as const, reviewStatus: 'pending' as const };
  });

  const decisions = state.decisions.map((d): Decision => {
    const trusted = d.answer?.evidence.every(valid) ? d.answer : null;
    const answer = trusted && { ...trusted, optionId: d.options.some((o) => o.id === trusted.optionId) ? trusted.optionId : null };
    // An answer and the "resolved" status only ever come together.
    const status = d.status === 'deactivated' ? d.status : answer && d.status === 'resolved' ? 'resolved' : 'open';
    return { ...d, evidence: d.evidence.filter(valid), status, answer: status === 'open' ? null : answer };
  });
  return ok(propagate({ ...state, ...syncLinks(items, decisions), reviewFlags }), warnings);
}
