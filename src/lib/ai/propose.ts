import type { ChangeProposal, EngineResult, ProjectState, ReplyDraft, Source } from '@/lib/contracts';
import { buildProposalFromReply } from '@/lib/engine';
import { tidyReply } from './tidy';

/**
 * The engine applies changes in order, so two updates of one item would leave only the later one's quotes.
 * They are folded into one change that carries both sets.
 */
function oneUpdatePerItem(changes: ChangeProposal['changes']): ChangeProposal['changes'] {
  const merged: ChangeProposal['changes'] = [];
  for (const change of changes) {
    const at = change.type === 'update_item' ? merged.findIndex((m) => m.type === 'update_item' && m.itemId === change.itemId) : -1;
    const earlier = merged[at];
    if (change.type !== 'update_item' || earlier?.type !== 'update_item') {
      merged.push(change);
      continue;
    }
    const quotes = [...(earlier.next.evidence ?? []), ...(change.next.evidence ?? [])];
    const evidence = [...new Map(quotes.map((e) => [`${e.sourceId}:${e.start}:${e.end}`, e])).values()];
    merged[at] = { ...earlier, previous: { ...change.previous, ...earlier.previous }, next: { ...earlier.next, ...change.next, evidence } };
  }
  return merged;
}

type Input = { project: ProjectState; source: Source; replyDraft: ReplyDraft; proposalId: string };

/**
 * Builds the proposal without repeated updates, but only keeps that version if the engine really applied
 * every confirmed pending change. Otherwise the model's own updates are used, so nothing is lost.
 */
export function proposeReply({ replyDraft, ...input }: Input): EngineResult<ChangeProposal> {
  const { preferred, fallback, confirmed } = tidyReply(input.project, replyDraft);
  const first = buildProposalFromReply({ ...input, replyDraft: preferred });
  const applied = (decisionId: string) =>
    first.ok && first.value.changes.some((c) => c.type === 'update_decision' && c.decisionId === decisionId && c.next.pendingChange?.status === 'applied');
  const result = confirmed.every(applied) ? first : buildProposalFromReply({ ...input, replyDraft: fallback });
  return result.ok ? { ...result, value: { ...result.value, changes: oneUpdatePerItem(result.value.changes) } } : result;
}
