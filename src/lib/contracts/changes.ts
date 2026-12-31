import { z } from "zod";
import {
  ExtractionDecisionCandidateSchema,
  ExtractionItemCandidateSchema,
  ExtractionRecommendationCandidateSchema,
} from "./extraction";
import {
  CommitmentSchema,
  ReviewFlagSchema,
  SourceSchema,
  SpecStatusSchema,
  StateChangeSchema,
} from "./project";

export { StateChangeSchema };
export type { StateChange } from "./project";

/**
 * Validated, reviewable set of state changes proposed against a specific
 * ProjectState version. Must not be treated as an applied state update.
 */
export const ChangeProposalSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  baseVersion: z.number().int().nonnegative(),
  source: SourceSchema,
  changes: z.array(StateChangeSchema),
  reviewFlags: z.array(ReviewFlagSchema),
});
export type ChangeProposal = z.infer<typeof ChangeProposalSchema>;

/**
 * Untrusted AI reply extraction candidate before deterministic verification
 * and conversion into a ChangeProposal.
 */
export const ReplyItemUpdateCandidateSchema = z.object({
  targetItemId: z.string().min(1),
  title: z.string().min(1).optional(),
  description: z.string().optional(),
  commitment: CommitmentSchema.optional(),
  specStatus: SpecStatusSchema.optional(),
  supersede: z.boolean().optional(),
  evidenceQuotes: z.array(z.string().min(1)),
});
export type ReplyItemUpdateCandidate = z.infer<
  typeof ReplyItemUpdateCandidateSchema
>;

export const ReplyDecisionResolutionCandidateSchema = z.object({
  targetDecisionId: z.string().min(1),
  selectedOptionId: z.string().min(1).nullable(),
  customAnswerText: z.string().min(1).nullable(),
  evidenceQuotes: z.array(z.string().min(1)),
});
export type ReplyDecisionResolutionCandidate = z.infer<
  typeof ReplyDecisionResolutionCandidateSchema
>;

export const ReplyDraftSchema = z.object({
  summary: z.string().min(1),
  newItems: z.array(ExtractionItemCandidateSchema),
  itemUpdates: z.array(ReplyItemUpdateCandidateSchema),
  decisionResolutions: z.array(ReplyDecisionResolutionCandidateSchema),
  newDecisions: z.array(ExtractionDecisionCandidateSchema),
  newRecommendations: z.array(ExtractionRecommendationCandidateSchema),
});
export type ReplyDraft = z.infer<typeof ReplyDraftSchema>;
