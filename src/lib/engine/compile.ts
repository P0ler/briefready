import type { Item, ProjectArtifacts, ProjectState } from '@/lib/contracts';
import { prioritizeDecisions } from './propagate';

const wording = (item: Item) => item.title + (item.provenance === 'builder-edited' ? ' (my wording)' : '');

/** Everything comes from one state. Only reviewed, active, confirmed points count as agreed. */
export function compileArtifacts(state: ProjectState): ProjectArtifacts {
  const active = state.items.filter((i) => i.lifecycle === 'active');
  const reviewed = active.filter((i) => i.reviewStatus === 'reviewed');
  const agreed = reviewed.filter((i) => i.commitment === 'confirmed' && i.evidence.length > 0);
  const excluded = reviewed.filter((i) => i.commitment === 'excluded' && i.evidence.length > 0);
  const open = prioritizeDecisions(state.decisions.filter((d) => d.status === 'open'));
  const notes = state.decisions.filter((d) => d.status === 'resolved' && d.answer && !d.answer.evidence.length);
  const pending = active.filter((i) => i.reviewStatus === 'pending' || i.commitment === 'tentative');

  const section = (heading: string, lines: string[]) => (lines.length ? [[heading, ...lines.map((l) => `- ${l}`)].join('\n')] : []);
  return {
    brief: [
      ...section('Agreed', agreed.map(wording)),
      ...section('To be confirmed', [...pending.map(wording), ...open.filter((d) => !pending.some((i) => d.linkedItemIds.includes(i.id))).map((d) => d.title)]),
      ...section('My notes (not confirmed by the client)', notes.map((d) => `${d.title}: ${d.answer!.text}`)),
      ...section('My additions (not confirmed by the client)', state.recommendations.filter((r) => r.status === 'accepted').map((r) => r.title)),
      ...section('Not included', excluded.map(wording)),
    ].join('\n\n'),
    checklist: agreed.map((i) => ({ itemId: i.id, text: wording(i) })),
    questions: open.map((d) => ({ decisionId: d.id, text: d.question + (d.options.length ? ` (${d.options.map((o) => o.label).join(' / ')})` : ''), impact: d.impact })),
    exclusions: excluded.map((i) => ({ itemId: i.id, text: wording(i) })),
  };
}
