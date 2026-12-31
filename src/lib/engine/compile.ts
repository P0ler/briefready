import type { DetectedGap, EngineResult, Item, ProjectArtifacts, ProjectState } from '@/lib/contracts';
import { prioritizeDecisions } from './propagate';
import { ok, sameEvidence } from './shared';

const wording = (item: Item) => item.title + (item.provenance === 'builder-edited' ? ' (my wording)' : '');

/** Everything comes from one state. Only reviewed, active, confirmed points count as agreed. */
export function compileArtifacts(state: ProjectState): EngineResult<ProjectArtifacts> {
  const active = state.items.filter((i) => i.lifecycle === 'active');
  const reviewed = active.filter((i) => i.reviewStatus === 'reviewed');
  const agreed = reviewed.filter((i) => i.commitment === 'confirmed' && i.evidence.length > 0);
  const excluded = reviewed.filter((i) => i.commitment === 'excluded' && i.evidence.length > 0);
  const open = prioritizeDecisions(state.decisions.filter((d) => d.status === 'open'));
  const notes = state.decisions.filter((d) => d.status === 'resolved' && d.answer && !d.answer.evidence.length);
  // Answers the client gave directly, with no point that already says the same.
  const answers = state.decisions.filter(
    (d) => d.status === 'resolved' && !!d.answer?.evidence.length &&
      !state.items.some((i) => i.lifecycle !== 'superseded' && i.evidence.some((e) => d.answer!.evidence.some((a) => sameEvidence(a, e)))),
  );
  const pending = active.filter((i) => i.reviewStatus === 'pending' || i.commitment === 'tentative');

  const section = (heading: string, lines: string[]) => (lines.length ? [[heading, ...lines.map((l) => `- ${l}`)].join('\n')] : []);
  return ok({
    brief: [
      ...section('Agreed', [...agreed.map(wording), ...answers.map((d) => `${d.title}: ${d.answer!.text}`)]),
      ...section('To be confirmed', [...pending.map(wording), ...open.filter((d) => !pending.some((i) => d.linkedItemIds.includes(i.id))).map((d) => d.title)]),
      ...section('My notes (not confirmed by the client)', notes.map((d) => `${d.title}: ${d.answer!.text}`)),
      ...section('My additions (not confirmed by the client)', state.recommendations.filter((r) => r.status === 'accepted').map((r) => r.title)),
      ...section('Not included', excluded.map(wording)),
    ].join('\n\n'),
    checklist: agreed.map((i) => ({ itemId: i.id, text: wording(i) })),
    questions: open.map((d) => ({ decisionId: d.id, text: d.question + (d.options.length ? ` (${d.options.map((o) => o.label).join(' / ')})` : ''), impact: d.impact })),
    exclusions: excluded.map((i) => ({ itemId: i.id, text: wording(i) })),
  });
}

export function detectGaps(project: ProjectState): DetectedGap[] {
  const active = project.items.filter((i) => i.lifecycle === 'active');
  return [
    ...active.filter((i) => !i.evidence.length).map((i): DetectedGap => ({ kind: 'missing-evidence', recordId: i.id, message: `No client quote for: ${i.title}` })),
    ...prioritizeDecisions(project.decisions.filter((d) => d.status === 'open')).map((d): DetectedGap => ({ kind: 'unresolved-decision', recordId: d.id, message: d.question })),
    ...active.filter((i) => i.specStatus === 'under-specified' && i.commitment !== 'excluded').map((i): DetectedGap => ({ kind: 'under-specified-item', recordId: i.id, message: `Needs more detail: ${i.title}` })),
  ];
}
