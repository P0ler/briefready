import {
  DecisionAnswerSchema,
  type Decision,
  type EngineResult,
  type Item,
  type ManualItemUpdateInput,
  type ProjectState,
  type ResolveDecisionInput,
  type StateChange,
  type UpdateRecommendationStatusInput,
} from "@/lib/contracts";
import { validateProjectState } from "./integrity";
import {
  canBeClientConfirmed,
  detectContextualSignals,
  fail,
  hasExactEvidenceSpan,
  ok,
  resolveEditedProvenance,
  sentenceContextAround,
} from "./shared";
import { commitTransaction } from "./transaction";

/**
 * Resolves or updates a decision answer (predefined option or custom text),
 * runs DecisionGraph reevaluation, and commits a traceable revision.
 */
export function resolveDecision({
  project,
  decisionId,
  answer,
  now,
  revisionId,
}: ResolveDecisionInput): EngineResult<ProjectState> {
  const validProject = validateProjectState(project);
  if (!validProject.ok) return validProject;

  const parsedAnswer = DecisionAnswerSchema.safeParse(answer);
  if (!parsedAnswer.success) {
    return fail("INVALID_SCHEMA", "Decision answer failed schema validation.", {
      issues: parsedAnswer.error.issues,
    });
  }

  const state = validProject.value;
  const decision = state.decisions.find((d) => d.id === decisionId);
  if (!decision) {
    return fail("NOT_FOUND", `Decision "${decisionId}" not found.`);
  }
  if (decision.status === "deactivated") {
    return fail(
      "INVALID_TRANSITION",
      `Deactivated decision "${decisionId}" cannot be resolved directly.`
    );
  }

  const nextAnswer = parsedAnswer.data;
  if (
    nextAnswer.optionId !== null &&
    !decision.options.some((opt) => opt.id === nextAnswer.optionId)
  ) {
    return fail(
      "INVALID_REFERENCE",
      `Option "${nextAnswer.optionId}" does not exist on decision "${decisionId}".`
    );
  }

  const sourceMap = new Map(state.sources.map((s) => [s.id, s]));
  for (const ev of nextAnswer.evidence) {
    const source = sourceMap.get(ev.sourceId);
    if (!source || !hasExactEvidenceSpan(source, ev)) {
      return fail(
        "EVIDENCE_NOT_FOUND",
        `Decision "${decisionId}" answer contains invalid evidence span.`
      );
    }
  }

  let items = state.items;
  let reviewFlags = state.reviewFlags;
  let updatedDecision: Decision = {
    ...decision,
    status: "resolved" as const,
    answer: nextAnswer,
  };
  const extraChanges: StateChange[] = [];
  const warnings: string[] = [];

  if (decision.pendingChange && decision.pendingChange.status === "pending") {
    const pc = decision.pendingChange;
    const isAccepted = nextAnswer.optionId === pc.acceptOptionId;
    const isExplicitReject =
      nextAnswer.optionId !== null && nextAnswer.optionId !== pc.acceptOptionId;

    if (isExplicitReject) {
      updatedDecision = {
        ...updatedDecision,
        pendingChange: { ...pc, status: "rejected" },
      };
      extraChanges.push({
        type: "update_decision",
        decisionId,
        previous: { pendingChange: pc },
        next: { pendingChange: updatedDecision.pendingChange },
      });
    } else if (isAccepted) {
      // Selecting acceptance without client confirmation evidence must not
      // silently establish a client-confirmed revision or withdrawal.
      if (nextAnswer.evidence.length === 0) {
        return fail(
          "EVIDENCE_NOT_FOUND",
          `Decision "${decisionId}" has a deferred scope change; valid client confirmation evidence is required to apply it.`
        );
      }

      // Reject reusing the original uncertain proposal evidence as confirmation.
      const isSameAsProposal = (ev: (typeof nextAnswer.evidence)[number]) =>
        pc.proposalEvidence.some(
          (p) =>
            p.sourceId === ev.sourceId &&
            p.start === ev.start &&
            p.end === ev.end &&
            p.quote === ev.quote
        );
      const distinctEvidence = nextAnswer.evidence.filter(
        (ev) => !isSameAsProposal(ev)
      );
      if (distinctEvidence.length === 0) {
        return fail(
          "EVIDENCE_NOT_FOUND",
          `Original uncertain proposal evidence for "${pc.id}" cannot authorize its own confirmation.`
        );
      }

      // Reject uncertain/conditional confirmation wording.
      const hasUncertainConfirm = distinctEvidence.some((ev) => {
        const src = sourceMap.get(ev.sourceId);
        if (!src) return false;
        const ctx = sentenceContextAround(src.text, ev.start, ev.end);
        return detectContextualSignals(ctx).some(
          (s) => s.kind === "uncertainty" || s.kind === "conditional"
        );
      });
      if (hasUncertainConfirm) {
        return fail(
          "INVALID_TRANSITION",
          `Confirmation evidence for deferred change "${pc.id}" still contains uncertainty or conditional language.`
        );
      }

      const target = state.items.find((i) => i.id === pc.targetItemId);
      const isStale =
        !target ||
        target.lifecycle === "superseded" ||
        (pc.operation.kind === "supersede" &&
          target.lifecycle !== pc.operation.previousLifecycle) ||
        (pc.operation.kind === "revise" &&
          Object.entries(pc.operation.previous).some(
            ([k, v]) =>
              v !== undefined &&
              target[k as keyof Item] !== v
          ));

      if (isStale || !target) {
        const invalidatedPc = {
          ...pc,
          status: "invalidated" as const,
          confirmationEvidence: nextAnswer.evidence,
        };
        updatedDecision = { ...updatedDecision, pendingChange: invalidatedPc };
        extraChanges.push({
          type: "update_decision",
          decisionId,
          previous: { pendingChange: pc },
          next: { pendingChange: invalidatedPc },
        });
        const flagMsg = `Deferred change "${pc.id}" invalidated because target item "${pc.targetItemId}" changed or was superseded.`;
        warnings.push(flagMsg);
        reviewFlags = [
          ...reviewFlags,
          {
            id: `flag_inv_${pc.id}`,
            itemId: target ? target.id : null,
            reason: flagMsg,
            status: "open",
          },
        ];
      } else if (pc.operation.kind === "supersede") {
        const appliedPc = {
          ...pc,
          status: "applied" as const,
          confirmationEvidence: nextAnswer.evidence,
        };
        updatedDecision = { ...updatedDecision, pendingChange: appliedPc };
        items = state.items.map((item) =>
          item.id === target.id
            ? { ...item, lifecycle: "superseded" as const }
            : item
        );
        extraChanges.push(
          {
            type: "update_decision",
            decisionId,
            previous: { pendingChange: pc },
            next: { pendingChange: appliedPc },
          },
          {
            type: "supersede_item",
            itemId: target.id,
            supersededByItemId: null,
            previousLifecycle: target.lifecycle,
            nextLifecycle: "superseded",
          }
        );
      } else {
        const appliedPc = {
          ...pc,
          status: "applied" as const,
          confirmationEvidence: nextAnswer.evidence,
        };
        updatedDecision = { ...updatedDecision, pendingChange: appliedPc };
        const mergedEvidence = [
          ...target.evidence,
          ...pc.proposalEvidence,
          ...nextAnswer.evidence,
        ];
        const nextItem: Item = {
          ...target,
          ...pc.operation.next,
          provenance: "client-quoted",
          reviewStatus: "pending",
          evidence: mergedEvidence,
        };
        items = state.items.map((item) =>
          item.id === target.id ? nextItem : item
        );
        extraChanges.push(
          {
            type: "update_decision",
            decisionId,
            previous: { pendingChange: pc },
            next: { pendingChange: appliedPc },
          },
          {
            type: "update_item",
            itemId: target.id,
            previous: {
              ...pc.operation.previous,
              provenance: target.provenance,
              reviewStatus: target.reviewStatus,
              evidence: target.evidence,
            },
            next: {
              ...pc.operation.next,
              provenance: "client-quoted",
              reviewStatus: "pending",
              evidence: mergedEvidence,
            },
          }
        );
      }
    }
  }

  const decisions: Decision[] = state.decisions.map((d) =>
    d.id === decisionId ? updatedDecision : d
  );

  const change: StateChange = {
    type: "resolve_decision",
    decisionId,
    previousStatus: decision.status,
    previousAnswer: decision.answer,
    nextStatus: "resolved",
    nextAnswer,
  };

  const committed = commitTransaction(
    state,
    { items, decisions, reviewFlags },
    {
      changes: [change, ...extraChanges],
      summary: `Resolved decision "${decision.title}".`,
      now,
      revisionId,
    }
  );
  if (!committed.ok) return committed;
  return warnings.length > 0
    ? ok(committed.value, [...committed.warnings, ...warnings])
    : committed;
}

/**
 * Controlled manual review and editing for items.
 *
 * - Editing `title` or `description` flips provenance to `"builder-edited"`.
 * - Human review (`reviewStatus: "reviewed"`) alone never establishes client
 *   agreement; confirming scope still requires valid supporting evidence.
 * - Reviewing an item resolves open ReviewFlags referencing that item.
 */
export function updateItemManually({
  project,
  itemId,
  patch,
  now,
  revisionId,
}: ManualItemUpdateInput): EngineResult<ProjectState> {
  const validProject = validateProjectState(project);
  if (!validProject.ok) return validProject;

  const state = validProject.value;
  const before = state.items.find((i) => i.id === itemId);
  if (!before) {
    return fail("NOT_FOUND", `Item "${itemId}" not found.`);
  }
  if (before.lifecycle === "superseded") {
    return fail(
      "INVALID_TRANSITION",
      `Superseded item "${itemId}" cannot be edited.`
    );
  }

  if (patch.title !== undefined && patch.title.trim().length === 0) {
    return fail("INVALID_SCHEMA", "Item title must not be empty.");
  }

  const provenance = resolveEditedProvenance(before, {
    title: patch.title,
    description: patch.description,
  });

  const nextCommitment = patch.commitment ?? before.commitment;
  const sourceMap = new Map(state.sources.map((s) => [s.id, s]));

  if (
    nextCommitment === "confirmed" &&
    !canBeClientConfirmed(before, sourceMap)
  ) {
    return fail(
      "EVIDENCE_NOT_FOUND",
      `Item "${itemId}" cannot be marked confirmed without valid client evidence.`
    );
  }

  const after: Item = {
    ...before,
    title: patch.title ?? before.title,
    description: patch.description ?? before.description,
    provenance,
    commitment: nextCommitment,
    specStatus: patch.specStatus ?? before.specStatus,
    reviewStatus: patch.reviewStatus ?? before.reviewStatus,
  };

  const trackedKeys = [
    "title",
    "description",
    "provenance",
    "commitment",
    "specStatus",
    "reviewStatus",
  ] as const;

  const changedKeys = trackedKeys.filter((k) => before[k] !== after[k]);

  const changes: StateChange[] = [];
  if (changedKeys.length > 0) {
    const previousPatch: Record<string, unknown> = {};
    const nextPatch: Record<string, unknown> = {};
    for (const key of changedKeys) {
      previousPatch[key] = before[key];
      nextPatch[key] = after[key];
    }
    changes.push({
      type: "update_item",
      itemId,
      previous: previousPatch,
      next: nextPatch,
    });
  }

  let reviewFlags = state.reviewFlags;
  if (after.reviewStatus === "reviewed") {
    const openFlags = state.reviewFlags.filter(
      (f) => f.itemId === itemId && f.status === "open"
    );
    if (openFlags.length > 0) {
      const openIds = new Set(openFlags.map((f) => f.id));
      reviewFlags = state.reviewFlags.map((f) =>
        openIds.has(f.id) ? { ...f, status: "resolved" as const } : f
      );
      for (const flag of openFlags) {
        changes.push({
          type: "resolve_review_flag",
          flagId: flag.id,
          previousStatus: "open",
          nextStatus: "resolved",
        });
      }
    }
  }

  if (changes.length === 0) {
    return ok(state);
  }

  const items = state.items.map((i) => (i.id === itemId ? after : i));
  return commitTransaction(
    state,
    { items, reviewFlags },
    {
      changes,
      summary:
        changedKeys.includes("reviewStatus") && after.reviewStatus === "reviewed"
          ? `Reviewed item "${after.title}".`
          : `Updated item "${after.title}".`,
      now,
      revisionId,
    }
  );
}

export interface RemoveItemInput {
  project: ProjectState;
  itemId: string;
  now: string;
  revisionId: string;
}

export interface ReopenDecisionInput {
  project: ProjectState;
  decisionId: string;
  now: string;
  revisionId: string;
}

/**
 * Controlled requirement removal. Transitions the target item to `superseded`
 * while preserving the record, its original evidence, and historical references.
 * Does not convert a freelancer removal into a client-confirmed exclusion.
 */
export function removeItem({
  project,
  itemId,
  now,
  revisionId,
}: RemoveItemInput): EngineResult<ProjectState> {
  const validProject = validateProjectState(project);
  if (!validProject.ok) return validProject;

  const state = validProject.value;
  const before = state.items.find((i) => i.id === itemId);
  if (!before) {
    return fail("NOT_FOUND", `Item "${itemId}" not found.`);
  }
  if (before.lifecycle === "superseded") {
    return fail(
      "INVALID_TRANSITION",
      `Item "${itemId}" is already superseded.`
    );
  }

  const items = state.items.map((item) =>
    item.id === itemId ? { ...item, lifecycle: "superseded" as const } : item
  );

  const changes: StateChange[] = [
    {
      type: "supersede_item",
      itemId,
      supersededByItemId: null,
      previousLifecycle: before.lifecycle,
      nextLifecycle: "superseded",
    },
  ];

  let reviewFlags = state.reviewFlags;
  const openFlags = state.reviewFlags.filter(
    (f) => f.itemId === itemId && f.status === "open"
  );
  if (openFlags.length > 0) {
    const openIds = new Set(openFlags.map((f) => f.id));
    reviewFlags = state.reviewFlags.map((f) =>
      openIds.has(f.id) ? { ...f, status: "resolved" as const } : f
    );
    for (const flag of openFlags) {
      changes.push({
        type: "resolve_review_flag",
        flagId: flag.id,
        previousStatus: "open",
        nextStatus: "resolved",
      });
    }
  }

  return commitTransaction(
    state,
    { items, reviewFlags },
    {
      changes,
      summary: `Removed (superseded) item "${before.title}".`,
      now,
      revisionId,
    }
  );
}

/**
 * Controlled decision reopening. Returns a resolved decision to `open` status,
 * clears its active answer while recording `previousAnswer` in revision history,
 * and reevaluates dependent decisions and items.
 *
 * Refuses to override `deactivated` decisions governed by dependency rules or
 * already-open decisions.
 */
export function reopenDecision({
  project,
  decisionId,
  now,
  revisionId,
}: ReopenDecisionInput): EngineResult<ProjectState> {
  const validProject = validateProjectState(project);
  if (!validProject.ok) return validProject;

  const state = validProject.value;
  const before = state.decisions.find((d) => d.id === decisionId);
  if (!before) {
    return fail("NOT_FOUND", `Decision "${decisionId}" not found.`);
  }
  if (before.status === "deactivated") {
    return fail(
      "INVALID_TRANSITION",
      `Deactivated decision "${decisionId}" cannot be reopened directly because it is inactive or governed by a dependency rule.`
    );
  }
  if (before.status === "open") {
    return fail(
      "INVALID_TRANSITION",
      `Decision "${decisionId}" is already open.`
    );
  }

  const decisions: Decision[] = state.decisions.map((d) =>
    d.id === decisionId ? { ...d, status: "open" as const, answer: null } : d
  );

  const change: StateChange = {
    type: "reopen_decision",
    decisionId,
    previousStatus: before.status,
    previousAnswer: before.answer,
    nextStatus: "open",
  };

  return commitTransaction(
    state,
    { decisions },
    {
      changes: [change],
      summary: `Reopened decision "${before.title}".`,
      now,
      revisionId,
    }
  );
}

/**
 * Updates a recommendation's status (`pending | accepted | dismissed`).
 * Accepting a recommendation never promotes it into confirmed client scope.
 */
export function updateRecommendationStatus({
  project,
  recommendationId,
  status,
  now,
  revisionId,
}: UpdateRecommendationStatusInput): EngineResult<ProjectState> {
  const validProject = validateProjectState(project);
  if (!validProject.ok) return validProject;

  const state = validProject.value;
  const before = state.recommendations.find((r) => r.id === recommendationId);
  if (!before) {
    return fail("NOT_FOUND", `Recommendation "${recommendationId}" not found.`);
  }

  if (before.status === status) {
    return ok(state);
  }

  const recommendations = state.recommendations.map((r) =>
    r.id === recommendationId ? { ...r, status } : r
  );

  const change: StateChange = {
    type: "update_recommendation",
    recommendationId,
    previous: { status: before.status },
    next: { status },
  };

  return commitTransaction(
    state,
    { recommendations },
    {
      changes: [change],
      summary: `Marked recommendation "${before.title}" as ${status}.`,
      now,
      revisionId,
    }
  );
}
