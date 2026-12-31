import type { ChangeProposal, EngineResult, ProjectState, ReplyDraft, Source } from '@/lib/contracts';
import { buildProposalFromReply } from '@/lib/engine';
import { tidyReply } from './tidy';

type Input = { project: ProjectState; source: Source; replyDraft: ReplyDraft; proposalId: string };

/**
 * Builds the proposal without repeated updates, but only keeps that version if the engine really produced
 * the item change from the confirmation. Otherwise the model's own updates are used, so nothing is lost.
 */
export function proposeReply({ replyDraft, ...input }: Input): EngineResult<ChangeProposal> {
  const { preferred, fallback, targets } = tidyReply(input.project, replyDraft);
  const first = buildProposalFromReply({ ...input, replyDraft: preferred });
  const applied = (target: string) => first.ok && first.value.changes.some((c) => (c.type === 'update_item' || c.type === 'supersede_item') && c.itemId === target);
  return targets.every(applied) ? first : buildProposalFromReply({ ...input, replyDraft: fallback });
}
