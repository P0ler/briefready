import { z } from "zod";
import {
  CommitmentSchema,
  DecisionDependencyActionSchema,
  DecisionImpactSchema,
  DecisionOriginSchema,
  DependencyOperatorSchema,
  ItemDependencyActionSchema,
  RecommendationCategorySchema,
  SpecStatusSchema,
} from "./project";

/**
 * Temporary candidate identifier scoped to a single AI extraction response
 * (for example, "item_1", "dec_1", "opt_1"). The deterministic engine maps
 * these temporary identifiers to canonical record IDs.
 */
export const CandidateTempIdSchema = z.string().min(1);
export type CandidateTempId = z.infer<typeof CandidateTempIdSchema>;

export const ExtractionItemCandidateSchema = z.object({
  tempId: CandidateTempIdSchema,
  title: z.string().min(1),
  description: z.string(),
  commitment: CommitmentSchema,
  specStatus: SpecStatusSchema,
  /** Verbatim quotes from the source text; UTF-16 offsets are resolved by the engine. */
  evidenceQuotes: z.array(z.string().min(1)),
  linkedDecisionTempIds: z.array(CandidateTempIdSchema),
});
export type ExtractionItemCandidate = z.infer<
  typeof ExtractionItemCandidateSchema
>;

export const ExtractionDecisionOptionCandidateSchema = z.object({
  tempId: CandidateTempIdSchema,
  label: z.string().min(1),
});
export type ExtractionDecisionOptionCandidate = z.infer<
  typeof ExtractionDecisionOptionCandidateSchema
>;

export const ExtractionDecisionCandidateSchema = z.object({
  tempId: CandidateTempIdSchema,
  title: z.string().min(1),
  question: z.string().min(1),
  linkedItemTempIds: z.array(CandidateTempIdSchema),
  evidenceQuotes: z.array(z.string().min(1)),
  origin: DecisionOriginSchema,
  impact: DecisionImpactSchema,
  options: z.array(ExtractionDecisionOptionCandidateSchema),
});
export type ExtractionDecisionCandidate = z.infer<
  typeof ExtractionDecisionCandidateSchema
>;

export const ExtractionDependencyEffectSchema = z.discriminatedUnion(
  "targetType",
  [
    z.object({
      targetType: z.literal("item"),
      targetTempId: CandidateTempIdSchema,
      action: ItemDependencyActionSchema,
    }),
    z.object({
      targetType: z.literal("decision"),
      targetTempId: CandidateTempIdSchema,
      action: DecisionDependencyActionSchema,
    }),
  ]
);
export type ExtractionDependencyEffect = z.infer<
  typeof ExtractionDependencyEffectSchema
>;

export const ExtractionDependencyCandidateSchema = z.object({
  triggerDecisionTempId: CandidateTempIdSchema,
  condition: z.object({
    operator: DependencyOperatorSchema,
    optionTempId: CandidateTempIdSchema,
  }),
  effects: z.array(ExtractionDependencyEffectSchema).min(1),
});
export type ExtractionDependencyCandidate = z.infer<
  typeof ExtractionDependencyCandidateSchema
>;

export const ExtractionRecommendationCandidateSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  category: RecommendationCategorySchema,
});
export type ExtractionRecommendationCandidate = z.infer<
  typeof ExtractionRecommendationCandidateSchema
>;

/**
 * Untrusted AI semantic extraction output.
 * Intentionally excludes canonical IDs, UTF-16 evidence offsets,
 * project version numbers, revision history, and review status.
 */
export const ExtractionDraftSchema = z.object({
  projectTitle: z.string().min(1),
  items: z.array(ExtractionItemCandidateSchema),
  decisions: z.array(ExtractionDecisionCandidateSchema),
  dependencies: z.array(ExtractionDependencyCandidateSchema),
  recommendations: z.array(ExtractionRecommendationCandidateSchema),
});
export type ExtractionDraft = z.infer<typeof ExtractionDraftSchema>;
