import { z } from "zod";

export const IsoTimestampSchema = z.iso.datetime();
export type IsoTimestamp = z.infer<typeof IsoTimestampSchema>;

export const SourceKindSchema = z.enum(["initial", "reply"]);
export type SourceKind = z.infer<typeof SourceKindSchema>;

export const SourceSchema = z.object({
  id: z.string().min(1),
  kind: SourceKindSchema,
  /** Original source text retained verbatim without normalization or rewriting. */
  text: z.string().min(1),
  createdAt: IsoTimestampSchema,
  /**
   * Engine-assigned strictly increasing ingest sequence within a project.
   * Immune to equal wall-clock timestamps and array reordering.
   */
  sequence: z.number().int().positive().optional(),
});
export type Source = z.infer<typeof SourceSchema>;

export const EvidenceSchema = z
  .object({
    sourceId: z.string().min(1),
    quote: z.string().min(1),
    /** Inclusive UTF-16 code unit start offset in the referenced source text. */
    start: z.number().int().nonnegative(),
    /** Exclusive UTF-16 code unit end offset in the referenced source text. */
    end: z.number().int().positive(),
  })
  .refine((evidence) => evidence.end > evidence.start, {
    message: "Evidence end offset must be greater than start offset",
    path: ["end"],
  });
export type Evidence = z.infer<typeof EvidenceSchema>;

export const ItemProvenanceSchema = z.enum(["client-quoted", "builder-edited"]);
export type ItemProvenance = z.infer<typeof ItemProvenanceSchema>;

export const CommitmentSchema = z.enum(["confirmed", "tentative", "excluded"]);
export type Commitment = z.infer<typeof CommitmentSchema>;

export const SpecStatusSchema = z.enum(["actionable", "under-specified"]);
export type SpecStatus = z.infer<typeof SpecStatusSchema>;

export const ItemLifecycleSchema = z.enum(["active", "inactive", "superseded"]);
export type ItemLifecycle = z.infer<typeof ItemLifecycleSchema>;

export const ReviewStatusSchema = z.enum(["pending", "reviewed"]);
export type ReviewStatus = z.infer<typeof ReviewStatusSchema>;

export const DeactivationOriginSchema = z.enum(["manual", "dependency"]);
export type DeactivationOrigin = z.infer<typeof DeactivationOriginSchema>;

export const ScopeClearanceModeSchema = z.enum([
  "decision-resolved",
  "builder-verified",
]);
export type ScopeClearanceMode = z.infer<typeof ScopeClearanceModeSchema>;

/**
 * Governed recovery record clearing a conditional/uncertain scope restriction
 * for a specific item snapshot using strictly subsequent verified client evidence.
 */
export const ScopeClearanceSchema = z.object({
  id: z.string().min(1),
  itemId: z.string().min(1),
  /** Snapshot of item title when clearance was recorded; invalidated if title changes materially. */
  itemTitle: z.string().min(1),
  /** Canonical semantic snapshot fingerprint covering id, title, description, commitment, and specStatus. */
  itemFingerprint: z.string().min(1).optional(),
  clearsUpToSequence: z.number().int().positive(),
  mode: ScopeClearanceModeSchema,
  decisionId: z.string().min(1).optional(),
  evidence: z.array(EvidenceSchema).min(1),
  verifiedAt: IsoTimestampSchema,
});
export type ScopeClearance = z.infer<typeof ScopeClearanceSchema>;

export const ItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
  provenance: ItemProvenanceSchema,
  commitment: CommitmentSchema,
  specStatus: SpecStatusSchema,
  lifecycle: ItemLifecycleSchema,
  reviewStatus: ReviewStatusSchema,
  evidence: z.array(EvidenceSchema),
  linkedDecisionIds: z.array(z.string().min(1)),
  deactivationOrigin: DeactivationOriginSchema.optional(),
  clearances: z.array(ScopeClearanceSchema).optional(),
});
export type Item = z.infer<typeof ItemSchema>;

export const DecisionOriginSchema = z.enum(["ambiguity", "missing", "tension"]);
export type DecisionOrigin = z.infer<typeof DecisionOriginSchema>;

export const DecisionImpactSchema = z.enum([
  "quote-blocking",
  "effort-shaping",
  "detail",
]);
export type DecisionImpact = z.infer<typeof DecisionImpactSchema>;

export const DecisionStatusSchema = z.enum(["open", "resolved", "deactivated"]);
export type DecisionStatus = z.infer<typeof DecisionStatusSchema>;

export const DecisionOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
});
export type DecisionOption = z.infer<typeof DecisionOptionSchema>;

export const AuthorizationModeSchema = z.enum([
  "ai-proposal",
  "builder-verified",
  "manual-override",
]);
export type AuthorizationMode = z.infer<typeof AuthorizationModeSchema>;

/**
 * Structured authorization record binding a decision, pending change,
 * canonical operation fingerprint, project version, and verified evidence.
 * Prevents silent cross-decision transfer and stale operation reuse.
 */
export const AuthorizationBindingSchema = z.object({
  decisionId: z.string().min(1),
  pendingChangeId: z.string().min(1),
  operationFingerprint: z.string().min(1),
  baseVersion: z.number().int().nonnegative(),
  mode: AuthorizationModeSchema,
  evidence: z.array(EvidenceSchema),
  verifiedAt: IsoTimestampSchema,
  revisionId: z.string().min(1).optional(),
});
export type AuthorizationBinding = z.infer<typeof AuthorizationBindingSchema>;

export const DecisionAnswerSchema = z.object({
  optionId: z.string().min(1).nullable(),
  text: z.string().min(1),
  evidence: z.array(EvidenceSchema),
  authorizationBinding: AuthorizationBindingSchema.optional(),
});
export type DecisionAnswer = z.infer<typeof DecisionAnswerSchema>;

export const PendingChangeStatusSchema = z.enum([
  "pending",
  "applied",
  "rejected",
  "invalidated",
]);
export type PendingChangeStatus = z.infer<typeof PendingChangeStatusSchema>;

export const PendingItemRevisionFieldsSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().optional(),
  commitment: CommitmentSchema.optional(),
  specStatus: SpecStatusSchema.optional(),
});
export type PendingItemRevisionFields = z.infer<
  typeof PendingItemRevisionFieldsSchema
>;

export const PendingItemOperationSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("revise"),
    previous: PendingItemRevisionFieldsSchema,
    next: PendingItemRevisionFieldsSchema,
  }),
  z.object({
    kind: z.literal("supersede"),
    previousLifecycle: ItemLifecycleSchema,
  }),
]);
export type PendingItemOperation = z.infer<typeof PendingItemOperationSchema>;

/**
 * Narrowly scoped, non-recursive deferred item change linked to a
 * clarification decision. Never encodes executable logic in option labels.
 */
export const PendingChangeSchema = z.object({
  id: z.string().min(1),
  targetItemId: z.string().min(1),
  acceptOptionId: z.string().min(1),
  operation: PendingItemOperationSchema,
  proposalEvidence: z.array(EvidenceSchema).min(1),
  confirmationEvidence: z.array(EvidenceSchema).optional(),
  authorization: AuthorizationBindingSchema.optional(),
  status: PendingChangeStatusSchema,
});
export type PendingChange = z.infer<typeof PendingChangeSchema>;

export const DecisionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  question: z.string().min(1),
  linkedItemIds: z.array(z.string().min(1)),
  evidence: z.array(EvidenceSchema),
  origin: DecisionOriginSchema,
  impact: DecisionImpactSchema,
  status: DecisionStatusSchema,
  options: z.array(DecisionOptionSchema),
  answer: DecisionAnswerSchema.nullable(),
  pendingChange: PendingChangeSchema.optional(),
  deactivationOrigin: DeactivationOriginSchema.optional(),
});
export type Decision = z.infer<typeof DecisionSchema>;

export const DependencyOperatorSchema = z.enum(["equals", "not-equals"]);
export type DependencyOperator = z.infer<typeof DependencyOperatorSchema>;

export const DependencyConditionSchema = z.object({
  operator: DependencyOperatorSchema,
  optionId: z.string().min(1),
});
export type DependencyCondition = z.infer<typeof DependencyConditionSchema>;

export const ItemDependencyActionSchema = z.enum(["activate", "deactivate"]);
export type ItemDependencyAction = z.infer<typeof ItemDependencyActionSchema>;

export const DecisionDependencyActionSchema = z.enum([
  "activate",
  "deactivate",
  "reopen",
]);
export type DecisionDependencyAction = z.infer<
  typeof DecisionDependencyActionSchema
>;

export const DependencyEffectSchema = z.discriminatedUnion("targetType", [
  z.object({
    targetType: z.literal("item"),
    targetId: z.string().min(1),
    action: ItemDependencyActionSchema,
  }),
  z.object({
    targetType: z.literal("decision"),
    targetId: z.string().min(1),
    action: DecisionDependencyActionSchema,
  }),
]);
export type DependencyEffect = z.infer<typeof DependencyEffectSchema>;

export const DependencySchema = z.object({
  id: z.string().min(1),
  triggerDecisionId: z.string().min(1),
  condition: DependencyConditionSchema,
  effects: z.array(DependencyEffectSchema).min(1),
});
export type Dependency = z.infer<typeof DependencySchema>;

export const RecommendationCategorySchema = z.enum([
  "best-practice",
  "compliance-reminder",
]);
export type RecommendationCategory = z.infer<
  typeof RecommendationCategorySchema
>;

export const RecommendationStatusSchema = z.enum([
  "pending",
  "accepted",
  "dismissed",
]);
export type RecommendationStatus = z.infer<typeof RecommendationStatusSchema>;

export const RecommendationSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  category: RecommendationCategorySchema,
  status: RecommendationStatusSchema,
});
export type Recommendation = z.infer<typeof RecommendationSchema>;

export const ReviewFlagStatusSchema = z.enum(["open", "resolved"]);
export type ReviewFlagStatus = z.infer<typeof ReviewFlagStatusSchema>;

export const ReviewFlagKindSchema = z.enum([
  "advisory",
  "authorization-hold",
  "conditional-scope",
  "conflict",
]);
export type ReviewFlagKind = z.infer<typeof ReviewFlagKindSchema>;

export const ReviewFlagSchema = z.object({
  id: z.string().min(1),
  itemId: z.string().min(1).nullable(),
  reason: z.string().min(1),
  status: ReviewFlagStatusSchema,
  kind: ReviewFlagKindSchema.optional(),
  decisionId: z.string().min(1).nullable().optional(),
  resolutionEvidence: z.array(EvidenceSchema).optional(),
});
export type ReviewFlag = z.infer<typeof ReviewFlagSchema>;

export const ItemMutableFieldsSchema = ItemSchema.omit({ id: true }).partial();
export type ItemMutableFields = z.infer<typeof ItemMutableFieldsSchema>;

export const DecisionMutableFieldsSchema = DecisionSchema.omit({
  id: true,
}).partial();
export type DecisionMutableFields = z.infer<typeof DecisionMutableFieldsSchema>;

export const DependencyMutableFieldsSchema = DependencySchema.omit({
  id: true,
}).partial();
export type DependencyMutableFields = z.infer<
  typeof DependencyMutableFieldsSchema
>;

export const RecommendationMutableFieldsSchema = RecommendationSchema.omit({
  id: true,
}).partial();
export type RecommendationMutableFields = z.infer<
  typeof RecommendationMutableFieldsSchema
>;

export const StateChangeSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("add_item"),
    item: ItemSchema,
  }),
  z.object({
    type: z.literal("update_item"),
    itemId: z.string().min(1),
    previous: ItemMutableFieldsSchema,
    next: ItemMutableFieldsSchema,
  }),
  z.object({
    type: z.literal("supersede_item"),
    itemId: z.string().min(1),
    supersededByItemId: z.string().min(1).nullable(),
    previousLifecycle: ItemLifecycleSchema,
    nextLifecycle: z.literal("superseded"),
  }),
  z.object({
    type: z.literal("add_decision"),
    decision: DecisionSchema,
  }),
  z.object({
    type: z.literal("update_decision"),
    decisionId: z.string().min(1),
    previous: DecisionMutableFieldsSchema,
    next: DecisionMutableFieldsSchema,
  }),
  z.object({
    type: z.literal("resolve_decision"),
    decisionId: z.string().min(1),
    previousStatus: DecisionStatusSchema,
    previousAnswer: DecisionAnswerSchema.nullable(),
    nextStatus: z.literal("resolved"),
    nextAnswer: DecisionAnswerSchema,
  }),
  z.object({
    type: z.literal("reopen_decision"),
    decisionId: z.string().min(1),
    previousStatus: DecisionStatusSchema,
    previousAnswer: DecisionAnswerSchema.nullable(),
    nextStatus: z.literal("open"),
  }),
  z.object({
    type: z.literal("add_dependency"),
    dependency: DependencySchema,
  }),
  z.object({
    type: z.literal("update_dependency"),
    dependencyId: z.string().min(1),
    previous: DependencyMutableFieldsSchema,
    next: DependencyMutableFieldsSchema,
  }),
  z.object({
    type: z.literal("remove_dependency"),
    dependencyId: z.string().min(1),
    previous: DependencySchema,
  }),
  z.object({
    type: z.literal("add_recommendation"),
    recommendation: RecommendationSchema,
  }),
  z.object({
    type: z.literal("update_recommendation"),
    recommendationId: z.string().min(1),
    previous: RecommendationMutableFieldsSchema,
    next: RecommendationMutableFieldsSchema,
  }),
  z.object({
    type: z.literal("resolve_review_flag"),
    flagId: z.string().min(1),
    previousStatus: ReviewFlagStatusSchema,
    nextStatus: z.literal("resolved"),
  }),
]);
export type StateChange = z.infer<typeof StateChangeSchema>;

export const RevisionSchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1).nullable(),
  createdAt: IsoTimestampSchema,
  summary: z.string().min(1),
  changes: z.array(StateChangeSchema),
});
export type Revision = z.infer<typeof RevisionSchema>;

export const ProjectStateSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  title: z.string().min(1),
  version: z.number().int().nonnegative(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  sources: z.array(SourceSchema),
  items: z.array(ItemSchema),
  decisions: z.array(DecisionSchema),
  dependencies: z.array(DependencySchema),
  recommendations: z.array(RecommendationSchema),
  revisions: z.array(RevisionSchema),
  reviewFlags: z.array(ReviewFlagSchema),
});
export type ProjectState = z.infer<typeof ProjectStateSchema>;
