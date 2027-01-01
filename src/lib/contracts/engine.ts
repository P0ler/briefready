import type { ProjectArtifacts } from "./artifacts";
import type { ChangeProposal, ReplyDraft } from "./changes";
import type { ExtractionDraft } from "./extraction";
import type {
  Commitment,
  Decision,
  DecisionAnswer,
  Evidence,
  ProjectState,
  RecommendationStatus,
  ReviewFlag,
  ReviewStatus,
  Source,
  SpecStatus,
} from "./project";

export type EngineErrorCode =
  | "INVALID_SCHEMA"
  | "INVALID_REFERENCE"
  | "DUPLICATE_ID"
  | "EVIDENCE_NOT_FOUND"
  | "STALE_VERSION"
  | "PROJECT_MISMATCH"
  | "INVALID_TRANSITION"
  | "DEPENDENCY_CYCLE"
  | "NOT_FOUND";

export interface EngineError {
  code: EngineErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export type EngineResult<T> =
  | {
      ok: true;
      value: T;
      warnings: string[];
    }
  | {
      ok: false;
      error: EngineError;
    };

export interface VerifiedEvidenceResult {
  verified: Evidence[];
  unmatchedQuotes: string[];
}

export interface DetectedGap {
  kind: "under-specified-item" | "unresolved-decision" | "missing-evidence";
  recordId: string;
  message: string;
}

export interface CreateProjectStateInput {
  projectId: string;
  source: Source;
  draft: ExtractionDraft;
  now: string;
}

export interface ValidateProposalInput {
  project: ProjectState;
  proposal: ChangeProposal;
}

export interface BuildProposalFromReplyInput {
  project: ProjectState;
  source: Source;
  replyDraft: ReplyDraft;
  proposalId: string;
}

export interface ApplyProposalInput {
  project: ProjectState;
  proposal: ChangeProposal;
  now: string;
  revisionId: string;
}

export interface ResolveDecisionInput {
  project: ProjectState;
  decisionId: string;
  answer: DecisionAnswer;
  now: string;
  revisionId: string;
}

export interface ManualItemUpdateInput {
  project: ProjectState;
  itemId: string;
  patch: {
    title?: string;
    description?: string;
    commitment?: Commitment;
    specStatus?: SpecStatus;
    reviewStatus?: ReviewStatus;
  };
  now: string;
  revisionId: string;
}

export interface ClearConditionalScopeInput {
  project: ProjectState;
  itemId: string;
  evidence: Evidence[];
  decisionId?: string;
  now: string;
  revisionId: string;
}

export interface UpdateRecommendationStatusInput {
  project: ProjectState;
  recommendationId: string;
  status: RecommendationStatus;
  now: string;
  revisionId: string;
}

export interface DeterministicEngine {
  verifyEvidence(
    source: Source,
    quotes: readonly string[]
  ): EngineResult<VerifiedEvidenceResult>;

  validateExtraction(
    source: Source,
    draft: ExtractionDraft
  ): EngineResult<{
    draft: ExtractionDraft;
    reviewFlags: ReviewFlag[];
  }>;

  detectGaps(project: ProjectState): DetectedGap[];

  createProjectState(
    input: CreateProjectStateInput
  ): EngineResult<ProjectState>;

  validateProjectState(project: ProjectState): EngineResult<ProjectState>;

  buildProposalFromReply(
    input: BuildProposalFromReplyInput
  ): EngineResult<ChangeProposal>;

  validateProposal(input: ValidateProposalInput): EngineResult<ChangeProposal>;

  applyProposal(input: ApplyProposalInput): EngineResult<ProjectState>;

  resolveDecision(input: ResolveDecisionInput): EngineResult<ProjectState>;

  propagateDependencies(project: ProjectState): EngineResult<ProjectState>;

  prioritizeDecisions(decisions: readonly Decision[]): Decision[];

  compileArtifacts(project: ProjectState): EngineResult<ProjectArtifacts>;

  updateItemManually(
    input: ManualItemUpdateInput
  ): EngineResult<ProjectState>;

  updateRecommendationStatus(
    input: UpdateRecommendationStatusInput
  ): EngineResult<ProjectState>;
}
