import {
  DecisionAnswerSchema,
  type AuthorizationBinding,
  type ClearConditionalScopeInput,
  type Decision,
  type EngineResult,
  type Evidence,
  type Item,
  type ManualItemUpdateInput,
  type ProjectState,
  type ResolveDecisionInput,
  type ScopeClearance,
  type StateChange,
  type UpdateRecommendationStatusInput,
} from "@/lib/contracts";
import { validateProjectState } from "./integrity";
import {
  canBeClientConfirmed,
  checkPendingChangeAuthorization,
  classifyReviewFlagKind,
  detectContextualSignals,
  ensureSourceSequences,
  fail,
  fingerprintItemSemantics,
  fingerprintOperation,
  getSourceSequenceMap,
  hasDeferralQualifier,
  hasExactEvidenceSpan,
  isAdequateItemEvidence,
  isScopeGatingConditionalSentence,
  ok,
  resolveEditedProvenance,
  sentenceContextAround,
} from "./shared";
import { commitTransaction } from "./transaction";

/**
 * Governed builder action constructing an explicit `AuthorizationBinding`
 * for a pending change. AI-generated candidates must never call this directly.
 */
export function buildBuilderAuthorizationBinding(input: {
  project: ProjectState;
  decisionId: string;
  evidence: Evidence[];
  verifiedAt: string;
  revisionId?: string;
}): EngineResult<AuthorizationBinding> {
  const validProject = validateProjectState(input.project);
  if (!validProject.ok) return validProject;
  const state = validProject.value;
  const decision = state.decisions.find((d) => d.id === input.decisionId);
  if (!decision || !decision.pendingChange) {
    return fail(
      "NOT_FOUND",
      `Decision "${input.decisionId}" does not have a pending change.`
    );
  }
  const pc = decision.pendingChange;
  const normalizedSources = ensureSourceSequences(state.sources);
  const sourceMap = new Map(normalizedSources.map((s) => [s.id, s]));
  for (const ev of input.evidence) {
    const src = sourceMap.get(ev.sourceId);
    if (!src || !hasExactEvidenceSpan(src, ev)) {
      return fail(
        "EVIDENCE_NOT_FOUND",
        `Invalid evidence span supplied for authorization binding on "${input.decisionId}".`
      );
    }
  }
  const target = state.items.find((i) => i.id === pc.targetItemId);
  const auth = checkPendingChangeAuthorization({
    pendingChange: pc,
    decisionId: decision.id,
    baseVersion: state.version,
    requireBuilderVerified: false,
    answerText: input.evidence.map((e) => e.quote).join(" "),
    evidence: input.evidence,
    sourceMap,
    projectSources: normalizedSources,
    targetItemTitle: target?.title,
  });
  if (!auth.authorized) {
    return fail(
      auth.errorCode ?? "INVALID_TRANSITION",
      auth.reason ?? `Cannot authorize pending change "${pc.id}".`
    );
  }
  return ok({
    decisionId: decision.id,
    pendingChangeId: pc.id,
    operationFingerprint: fingerprintOperation(pc.operation),
    baseVersion: state.version,
    mode: "builder-verified",
    evidence: [...input.evidence],
    verifiedAt: input.verifiedAt,
    ...(input.revisionId ? { revisionId: input.revisionId } : {}),
  });
}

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

      // Enforce authorization binding invariants and prevent unverified
      // sequential reuse of the exact same confirmation span across multiple
      // pendingChange acceptances unless each carries an explicit
      // `builder-verified` binding.
      const hasBuilderVerifiedBinding =
        nextAnswer.authorizationBinding?.mode === "builder-verified";
      if (!hasBuilderVerifiedBinding) {
        const reusedFrom = state.decisions.find(
          (other) =>
            other.id !== decisionId &&
            other.pendingChange?.status === "applied" &&
            other.pendingChange.confirmationEvidence?.some((prevEv) =>
              nextAnswer.evidence.some(
                (ev) =>
                  ev.sourceId === prevEv.sourceId &&
                  ev.start === prevEv.start &&
                  ev.end === prevEv.end
              )
            )
        );
        if (reusedFrom) {
          return fail(
            "INVALID_TRANSITION",
            `Shared confirmation evidence span was already used to authorize "${reusedFrom.id}". Provide an explicit builder-verified AuthorizationBinding for "${decisionId}".`
          );
        }
      }

      const normalizedSources = ensureSourceSequences(state.sources);
      const normalizedSourceMap = new Map(normalizedSources.map((s) => [s.id, s]));
      const targetForAuth = state.items.find((i) => i.id === pc.targetItemId);
      const auth = checkPendingChangeAuthorization({
        pendingChange: pc,
        decisionId: decision.id,
        baseVersion: state.version,
        authorizationBinding: nextAnswer.authorizationBinding,
        requireBuilderVerified: true,
        answerText: nextAnswer.text,
        evidence: nextAnswer.evidence,
        sourceMap: normalizedSourceMap,
        projectSources: normalizedSources,
        targetItemTitle: targetForAuth?.title,
      });
      if (!auth.authorized) {
        return fail(
          auth.errorCode ?? "INVALID_TRANSITION",
          auth.reason ??
            `Deferred change "${pc.id}" could not be authorized by the supplied evidence.`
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
            kind: "authorization-hold",
          },
        ];
      } else if (pc.operation.kind === "supersede") {
        const appliedPc = {
          ...pc,
          status: "applied" as const,
          confirmationEvidence: nextAnswer.evidence,
          ...(nextAnswer.authorizationBinding
            ? { authorization: nextAnswer.authorizationBinding }
            : {}),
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
          ...(nextAnswer.authorizationBinding
            ? { authorization: nextAnswer.authorizationBinding }
            : {}),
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
    commitment: patch.commitment,
    specStatus: patch.specStatus,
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
    // Ordinary review only clears `advisory` flags. Enforceable gates
    // (`authorization-hold`, `conditional-scope`, `conflict`) remain open
    // until resolved through governed actions.
    const openFlags = state.reviewFlags.filter(
      (f) =>
        f.itemId === itemId &&
        f.status === "open" &&
        classifyReviewFlagKind(f) === "advisory"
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
 * Governed recovery for manually deactivated (`deactivationOrigin: "manual"`)
 * items. Explicitly clears `deactivationOrigin` and restores `lifecycle: "active"`.
 * Never resurrects `superseded` (removed) scope.
 */
export function reactivateItemManually({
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
      `Superseded item "${itemId}" cannot be reactivated.`
    );
  }
  if (before.lifecycle === "active") {
    return ok(state);
  }

  const nextItem: Item = { ...before, lifecycle: "active" };
  delete nextItem.deactivationOrigin;
  const items = state.items.map((i) => (i.id === itemId ? nextItem : i));

  const change: StateChange = {
    type: "update_item",
    itemId,
    previous: {
      lifecycle: before.lifecycle,
      ...(before.deactivationOrigin !== undefined
        ? { deactivationOrigin: before.deactivationOrigin }
        : {}),
    },
    next: { lifecycle: "active" },
  };

  return commitTransaction(
    state,
    { items },
    {
      changes: [change],
      summary: `Manually reactivated item "${before.title}".`,
      now,
      revisionId,
    }
  );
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
 * Governed recovery command for clearing a conditional or uncertain scope
 * restriction on an item (including items without a linked decision).
 * Bound to the item's ID and current title snapshot, requiring strictly
 * subsequent, adequate, non-interrogative, clean client evidence.
 */
export function clearConditionalScope({
  project,
  itemId,
  evidence,
  decisionId,
  now,
  revisionId,
}: ClearConditionalScopeInput): EngineResult<ProjectState> {
  const validProject = validateProjectState(project);
  if (!validProject.ok) return validProject;
  const state = validProject.value;

  const item = state.items.find((i) => i.id === itemId);
  if (!item) {
    return fail("NOT_FOUND", `Item "${itemId}" not found.`);
  }
  if (item.lifecycle !== "active") {
    return fail(
      "INVALID_TRANSITION",
      `Cannot clear conditional scope on non-active item "${itemId}".`
    );
  }
  if (evidence.length === 0) {
    return fail(
      "EVIDENCE_NOT_FOUND",
      `Clearing conditional scope on "${itemId}" requires verified client confirmation evidence.`
    );
  }
  if (decisionId && !state.decisions.some((d) => d.id === decisionId)) {
    return fail("INVALID_REFERENCE", `Decision "${decisionId}" not found.`);
  }

  const sourceMap = new Map(state.sources.map((s) => [s.id, s]));
  const seqMap = getSourceSequenceMap(state.sources);

  let restrictedSeq = 0;
  for (const ev of item.evidence) {
    const src = sourceMap.get(ev.sourceId);
    if (!src) continue;
    const seq = seqMap.get(ev.sourceId) ?? 0;
    const ctx = sentenceContextAround(src.text, ev.start, ev.end);
    if (
      isScopeGatingConditionalSentence(ctx) ||
      detectContextualSignals(ctx).some((s) => s.kind === "uncertainty")
    ) {
      restrictedSeq = Math.max(restrictedSeq, seq);
    }
  }
  if (restrictedSeq === 0) {
    restrictedSeq = Math.max(
      1,
      ...item.evidence.map((ev) => seqMap.get(ev.sourceId) ?? 1)
    );
  }

  for (const ev of evidence) {
    const src = sourceMap.get(ev.sourceId);
    if (!src || !hasExactEvidenceSpan(src, ev)) {
      return fail(
        "EVIDENCE_NOT_FOUND",
        `Clearance evidence for "${itemId}" does not match its source verbatim.`
      );
    }
    if (!isAdequateItemEvidence(ev, src)) {
      return fail(
        "EVIDENCE_NOT_FOUND",
        `Clearance evidence quote "${ev.quote}" is too short or non-informative.`
      );
    }
    const evSeq = seqMap.get(ev.sourceId) ?? 0;
    if (evSeq <= restrictedSeq) {
      return fail(
        "INVALID_TRANSITION",
        `Clearance evidence must come from a source strictly newer than the conditional restriction.`
      );
    }
    const ctx = sentenceContextAround(src.text, ev.start, ev.end);
    if (ctx.trim().endsWith("?")) {
      return fail(
        "INVALID_TRANSITION",
        `A question cannot clear conditional scope on "${itemId}".`
      );
    }
    if (
      isScopeGatingConditionalSentence(ctx) ||
      hasDeferralQualifier(ctx) ||
      detectContextualSignals(ctx).some((s) => s.kind === "uncertainty")
    ) {
      return fail(
        "INVALID_TRANSITION",
        `Clearance evidence contains conditional, uncertainty, or deferral wording.`
      );
    }
  }

  const clearance: ScopeClearance = {
    id: `clr_${itemId}_${(item.clearances?.length ?? 0) + 1}`,
    itemId: item.id,
    itemTitle: item.title,
    itemFingerprint: fingerprintItemSemantics(item),
    clearsUpToSequence: restrictedSeq,
    mode: decisionId ? "decision-resolved" : "builder-verified",
    ...(decisionId ? { decisionId } : {}),
    evidence: [...evidence],
    verifiedAt: now,
  };

  const nextItem: Item = {
    ...item,
    clearances: [...(item.clearances ?? []), clearance],
  };
  const items = state.items.map((i) => (i.id === item.id ? nextItem : i));
  const changes: StateChange[] = [
    {
      type: "update_item",
      itemId: item.id,
      previous: { clearances: item.clearances ?? [] },
      next: { clearances: nextItem.clearances ?? [] },
    },
  ];

  const reviewFlags = state.reviewFlags.map((flag) => {
    if (
      flag.itemId === item.id &&
      flag.status === "open" &&
      classifyReviewFlagKind(flag) === "conditional-scope"
    ) {
      changes.push({
        type: "resolve_review_flag",
        flagId: flag.id,
        previousStatus: "open",
        nextStatus: "resolved",
      });
      return {
        ...flag,
        status: "resolved" as const,
        resolutionEvidence: [...evidence],
      };
    }
    return flag;
  });

  return commitTransaction(
    state,
    { items, reviewFlags },
    {
      changes,
      summary: `Cleared conditional scope on "${item.title}" with verified client confirmation.`,
      now,
      revisionId,
    }
  );
}

export interface AuthorizedBatchApproval {
  decisionId: string;
  optionId: string;
  text: string;
  evidence: Evidence[];
  authorizationBinding: AuthorizationBinding;
}

export interface ApplyAuthorizedBatchInput {
  project: ProjectState;
  approvals: AuthorizedBatchApproval[];
  now: string;
  revisionId: string;
}

/**
 * Atomically authorizes and applies multiple explicitly approved pending-change
 * decisions in a single transaction (version increments exactly once).
 *
 * - Every approval must carry an explicit `mode: "builder-verified"` binding
 *   matching `project.version`, its `decisionId`, its `pendingChangeId`, and
 *   its canonical `operationFingerprint`.
 * - No version invalidation occurs between operations in the same batch.
 * - All-or-nothing: if any approval fails, returns error with zero state change.
 */
export function applyAuthorizedBatch({
  project,
  approvals,
  now,
  revisionId,
}: ApplyAuthorizedBatchInput): EngineResult<ProjectState> {
  const validProject = validateProjectState(project);
  if (!validProject.ok) return validProject;
  const state = validProject.value;

  if (approvals.length === 0) {
    return fail("INVALID_SCHEMA", "Authorized batch must contain at least one approval.");
  }

  const seenDecisions = new Set<string>();
  const normalizedSources = ensureSourceSequences(state.sources);
  const sourceMap = new Map(normalizedSources.map((s) => [s.id, s]));
  const itemsById = new Map(state.items.map((i) => [i.id, i]));
  const decisionsById = new Map(state.decisions.map((d) => [d.id, d]));
  const changes: StateChange[] = [];
  const reviewFlags = [...state.reviewFlags];

  for (const approval of approvals) {
    if (seenDecisions.has(approval.decisionId)) {
      return fail(
        "DUPLICATE_ID",
        `Duplicate decisionId "${approval.decisionId}" in authorized batch.`
      );
    }
    seenDecisions.add(approval.decisionId);

    const decision = decisionsById.get(approval.decisionId);
    if (!decision) {
      return fail("NOT_FOUND", `Decision "${approval.decisionId}" not found.`);
    }
    if (decision.status === "deactivated") {
      return fail(
        "INVALID_TRANSITION",
        `Deactivated decision "${approval.decisionId}" cannot be authorized.`
      );
    }
    const pc = decision.pendingChange;
    if (!pc || pc.status !== "pending") {
      return fail(
        "INVALID_TRANSITION",
        `Decision "${approval.decisionId}" has no pending change to authorize.`
      );
    }
    if (approval.optionId !== pc.acceptOptionId) {
      return fail(
        "INVALID_TRANSITION",
        `Approval option "${approval.optionId}" does not match acceptOptionId "${pc.acceptOptionId}" on "${approval.decisionId}".`
      );
    }
    if (approval.authorizationBinding.mode !== "builder-verified") {
      return fail(
        "INVALID_TRANSITION",
        `Batch approval for "${approval.decisionId}" requires mode "builder-verified".`
      );
    }

    for (const ev of approval.evidence) {
      const src = sourceMap.get(ev.sourceId);
      if (!src || !hasExactEvidenceSpan(src, ev)) {
        return fail(
          "EVIDENCE_NOT_FOUND",
          `Invalid evidence span supplied for "${approval.decisionId}".`
        );
      }
    }

    const target = itemsById.get(pc.targetItemId);
    const auth = checkPendingChangeAuthorization({
      pendingChange: pc,
      decisionId: decision.id,
      baseVersion: state.version,
      authorizationBinding: approval.authorizationBinding,
      requireBuilderVerified: true,
      answerText: approval.text,
      evidence: approval.evidence,
      sourceMap,
      projectSources: normalizedSources,
      targetItemTitle: target?.title,
    });
    if (!auth.authorized) {
      return fail(
        auth.errorCode ?? "INVALID_TRANSITION",
        auth.reason ?? `Authorization failed for "${approval.decisionId}".`
      );
    }

    const isStale =
      !target ||
      target.lifecycle === "superseded" ||
      (pc.operation.kind === "supersede" &&
        target.lifecycle !== pc.operation.previousLifecycle) ||
      (pc.operation.kind === "revise" &&
        Object.entries(pc.operation.previous).some(
          ([k, v]) => v !== undefined && target[k as keyof Item] !== v
        ));
    if (isStale || !target) {
      return fail(
        "INVALID_TRANSITION",
        `Deferred change "${pc.id}" is stale because target item "${pc.targetItemId}" changed or was superseded.`
      );
    }

    const appliedPc = {
      ...pc,
      status: "applied" as const,
      confirmationEvidence: [...approval.evidence],
      authorization: approval.authorizationBinding,
    };
    const nextAnswer = {
      optionId: approval.optionId,
      text: approval.text,
      evidence: [...approval.evidence],
      authorizationBinding: approval.authorizationBinding,
    };
    decisionsById.set(decision.id, {
      ...decision,
      status: "resolved",
      answer: nextAnswer,
      pendingChange: appliedPc,
    });
    changes.push(
      {
        type: "resolve_decision",
        decisionId: decision.id,
        previousStatus: decision.status,
        previousAnswer: decision.answer,
        nextStatus: "resolved",
        nextAnswer,
      },
      {
        type: "update_decision",
        decisionId: decision.id,
        previous: { pendingChange: pc },
        next: { pendingChange: appliedPc },
      }
    );

    if (pc.operation.kind === "supersede") {
      itemsById.set(target.id, { ...target, lifecycle: "superseded" });
      changes.push({
        type: "supersede_item",
        itemId: target.id,
        supersededByItemId: null,
        previousLifecycle: target.lifecycle,
        nextLifecycle: "superseded",
      });
    } else {
      const mergedEvidence = [
        ...target.evidence,
        ...pc.proposalEvidence,
        ...approval.evidence,
      ];
      const nextItem: Item = {
        ...target,
        ...pc.operation.next,
        provenance: "client-quoted",
        reviewStatus: "pending",
        evidence: mergedEvidence,
      };
      itemsById.set(target.id, nextItem);
      changes.push({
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
      });
    }

    for (let i = 0; i < reviewFlags.length; i++) {
      const flag = reviewFlags[i]!;
      if (
        flag.status === "open" &&
        classifyReviewFlagKind(flag) === "authorization-hold" &&
        flag.decisionId === decision.id
      ) {
        reviewFlags[i] = {
          ...flag,
          status: "resolved",
          resolutionEvidence: [...approval.evidence],
        };
        changes.push({
          type: "resolve_review_flag",
          flagId: flag.id,
          previousStatus: "open",
          nextStatus: "resolved",
        });
      }
    }
  }

  return commitTransaction(
    state,
    {
      items: state.items.map((i) => itemsById.get(i.id)!),
      decisions: state.decisions.map((d) => decisionsById.get(d.id)!),
      reviewFlags,
    },
    {
      changes,
      summary: `Applied ${approvals.length} explicitly verified deferred scope change(s).`,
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
