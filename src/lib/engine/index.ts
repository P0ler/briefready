import type { DeterministicEngine } from '@/lib/contracts';
import { resolveDecision, updateItemManually, updateRecommendationStatus } from './commands';
import { compileArtifacts, detectGaps } from './compile';
import { createProjectState, validateExtraction } from './create';
import { verifyEvidence } from './evidence';
import { prioritizeDecisions, propagateDependencies } from './propagate';
import { applyProposal, buildProposalFromReply, validateProposal } from './proposal';
import { validateProjectState } from './validate';

/** Longest client message we accept, in characters. */
export const MAX_INPUT = 5000;

export const engine: DeterministicEngine = {
  verifyEvidence, validateExtraction, detectGaps, createProjectState, validateProjectState, buildProposalFromReply, validateProposal,
  applyProposal, resolveDecision, propagateDependencies, prioritizeDecisions, compileArtifacts, updateItemManually, updateRecommendationStatus,
};

export {
  verifyEvidence, validateExtraction, detectGaps, createProjectState, validateProjectState, buildProposalFromReply, validateProposal,
  applyProposal, resolveDecision, propagateDependencies, prioritizeDecisions, compileArtifacts, updateItemManually, updateRecommendationStatus,
};
export { confirmItem, removeItem, reopenDecision } from './commands';
