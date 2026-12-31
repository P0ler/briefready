export { findQuote as verifyEvidence } from './evidence';
export { validateExtraction, detectGaps, createProjectState } from './create';
export { buildProposal, validateProposal, applyProposal } from './proposal';
export { resolveDecision, acceptItem, acceptAll, confirmItem, editItem, removeItem, setRecommendation } from './commands';
export { propagateDependencies, prioritizeDecisions } from './propagate';
export { compileArtifacts } from './compile';
export { validateProjectState } from './validate';
export type { Result } from './shared';
