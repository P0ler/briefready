import {
  ProjectStateSchema,
  type EngineResult,
  type Evidence,
  type ProjectState,
  type Source,
} from "@/lib/contracts";
import {
  canBeClientConfirmed,
  fail,
  fingerprintOperation,
  hasExactEvidenceSpan,
  ok,
  unique,
} from "./shared";

function findDuplicateId(records: ReadonlyArray<{ id: string }>): string | null {
  const seen = new Set<string>();
  for (const record of records) {
    if (seen.has(record.id)) return record.id;
    seen.add(record.id);
  }
  return null;
}

function validateEvidenceList(
  sourceMap: ReadonlyMap<string, Source>,
  evidenceList: readonly Evidence[],
  ownerLabel: string
): EngineResult<true> {
  for (const ev of evidenceList) {
    const source = sourceMap.get(ev.sourceId);
    if (!source) {
      return fail(
        "INVALID_REFERENCE",
        `${ownerLabel} references unknown sourceId "${ev.sourceId}".`
      );
    }
    if (!hasExactEvidenceSpan(source, ev)) {
      return fail(
        "EVIDENCE_NOT_FOUND",
        `${ownerLabel} contains evidence that does not match source "${ev.sourceId}" at UTF-16 span [${ev.start}, ${ev.end}).`
      );
    }
  }
  return ok(true);
}

/**
 * Validates an externally supplied or constructed ProjectState without
 * mutating the input object.
 *
 * Enforces Zod schema conformance (including `schemaVersion === 1`), unique IDs,
 * valid cross-record references, exact UTF-16 evidence spans, decision
 * answer/status consistency, dependency references, provenance invariants,
 * and revision source references.
 */
export function validateProjectState(
  project: ProjectState
): EngineResult<ProjectState> {
  const parsed = ProjectStateSchema.safeParse(project);
  if (!parsed.success) {
    return fail("INVALID_SCHEMA", "Project state failed schema validation.", {
      issues: parsed.error.issues,
    });
  }

  const state = parsed.data;
  const warnings: string[] = [];

  // 1. Unique IDs per collection and across primary entity namespaces.
  const collections: ReadonlyArray<[string, ReadonlyArray<{ id: string }>]> = [
    ["sources", state.sources],
    ["items", state.items],
    ["decisions", state.decisions],
    ["dependencies", state.dependencies],
    ["recommendations", state.recommendations],
    ["revisions", state.revisions],
    ["reviewFlags", state.reviewFlags],
  ];

  for (const [name, records] of collections) {
    const duplicate = findDuplicateId(records);
    if (duplicate !== null) {
      return fail(
        "DUPLICATE_ID",
        `Duplicate ID "${duplicate}" found in ${name}.`
      );
    }
  }

  const itemIds = new Set(state.items.map((i) => i.id));
  const decisionIds = new Set(state.decisions.map((d) => d.id));
  const recommendationIds = new Set(state.recommendations.map((r) => r.id));

  for (const recId of recommendationIds) {
    if (itemIds.has(recId)) {
      return fail(
        "DUPLICATE_ID",
        `Recommendation ID "${recId}" collides with an item ID.`
      );
    }
  }

  for (const decisionId of decisionIds) {
    if (itemIds.has(decisionId)) {
      return fail(
        "DUPLICATE_ID",
        `Decision ID "${decisionId}" collides with an item ID.`
      );
    }
  }

  const sourceMap = new Map(state.sources.map((s) => [s.id, s]));
  const decisionMap = new Map(state.decisions.map((d) => [d.id, d]));

  // 1b. Canonical source sequence uniqueness & timestamp-order advisory check.
  const seenSequences = new Set<number>();
  const sequencedSources: Array<{ id: string; seq: number; time: number }> = [];
  for (const src of state.sources) {
    if (src.sequence !== undefined) {
      if (seenSequences.has(src.sequence)) {
        return fail(
          "DUPLICATE_ID",
          `Duplicate source sequence ${src.sequence} found on source "${src.id}".`
        );
      }
      seenSequences.add(src.sequence);
      sequencedSources.push({
        id: src.id,
        seq: src.sequence,
        time: Date.parse(src.createdAt),
      });
    }
  }
  const bySeq = [...sequencedSources].sort((a, b) => a.seq - b.seq);
  for (let i = 1; i < bySeq.length; i++) {
    const prev = bySeq[i - 1]!;
    const curr = bySeq[i]!;
    if (Number.isFinite(prev.time) && Number.isFinite(curr.time) && curr.time < prev.time) {
      warnings.push(
        `Source "${curr.id}" (sequence ${curr.seq}) has an earlier timestamp than "${prev.id}" (sequence ${prev.seq}). Verify imported chronology.`
      );
    }
  }

  // 2. Validate items: evidence spans, linkedDecisionIds, provenance invariants.
  for (const item of state.items) {
    const evCheck = validateEvidenceList(
      sourceMap,
      item.evidence,
      `Item "${item.id}"`
    );
    if (!evCheck.ok) return evCheck;

    for (const decisionId of item.linkedDecisionIds) {
      if (!decisionIds.has(decisionId)) {
        return fail(
          "INVALID_REFERENCE",
          `Item "${item.id}" references unknown decisionId "${decisionId}".`
        );
      }
    }

    if (item.commitment === "confirmed") {
      if (!canBeClientConfirmed(item, sourceMap)) {
        return fail(
          "EVIDENCE_NOT_FOUND",
          item.provenance === "builder-edited"
            ? `Builder-edited item "${item.id}" cannot be marked confirmed without valid client evidence.`
            : `Client-quoted confirmed item "${item.id}" has no supporting evidence.`
        );
      }
      if (item.provenance === "builder-edited" && item.lifecycle === "active") {
        warnings.push(
          `Builder-edited requirement "${item.title}" differs from verbatim client quotes. Verify client agreement before confirming.`
        );
      }
    }

    if (item.clearances) {
      for (const clearance of item.clearances) {
        if (clearance.itemId !== item.id) {
          return fail(
            "INVALID_REFERENCE",
            `ScopeClearance "${clearance.id}" targets item "${clearance.itemId}", not "${item.id}".`
          );
        }
        if (clearance.decisionId && !decisionIds.has(clearance.decisionId)) {
          return fail(
            "INVALID_REFERENCE",
            `ScopeClearance "${clearance.id}" references unknown decisionId "${clearance.decisionId}".`
          );
        }
        const clEvCheck = validateEvidenceList(
          sourceMap,
          clearance.evidence,
          `Item "${item.id}" clearance "${clearance.id}"`
        );
        if (!clEvCheck.ok) return clEvCheck;
      }
    }
  }

  // 3. Validate decisions: evidence, options uniqueness, links, status/answer consistency.
  for (const decision of state.decisions) {
    const evCheck = validateEvidenceList(
      sourceMap,
      decision.evidence,
      `Decision "${decision.id}"`
    );
    if (!evCheck.ok) return evCheck;

    const duplicateOption = findDuplicateId(decision.options);
    if (duplicateOption !== null) {
      return fail(
        "DUPLICATE_ID",
        `Duplicate option ID "${duplicateOption}" in decision "${decision.id}".`
      );
    }

    for (const itemId of decision.linkedItemIds) {
      if (!itemIds.has(itemId)) {
        return fail(
          "INVALID_REFERENCE",
          `Decision "${decision.id}" references unknown itemId "${itemId}".`
        );
      }
    }

    if (decision.status === "resolved" && decision.answer === null) {
      return fail(
        "INVALID_TRANSITION",
        `Resolved decision "${decision.id}" is missing an answer.`
      );
    }

    if (decision.status === "open" && decision.answer !== null) {
      return fail(
        "INVALID_TRANSITION",
        `Open decision "${decision.id}" must not carry an answer.`
      );
    }

    if (decision.answer !== null) {
      if (
        decision.answer.optionId !== null &&
        !decision.options.some((opt) => opt.id === decision.answer!.optionId)
      ) {
        return fail(
          "INVALID_REFERENCE",
          `Decision "${decision.id}" answer references unknown optionId "${decision.answer.optionId}".`
        );
      }

      const answerEvCheck = validateEvidenceList(
        sourceMap,
        decision.answer.evidence,
        `Decision "${decision.id}" answer`
      );
      if (!answerEvCheck.ok) return answerEvCheck;

      if (decision.answer.authorizationBinding) {
        const binding = decision.answer.authorizationBinding;
        if (binding.decisionId !== decision.id) {
          return fail(
            "INVALID_REFERENCE",
            `AuthorizationBinding on decision "${decision.id}" targets "${binding.decisionId}".`
          );
        }
        const bindEvCheck = validateEvidenceList(
          sourceMap,
          binding.evidence,
          `Decision "${decision.id}" authorizationBinding`
        );
        if (!bindEvCheck.ok) return bindEvCheck;
      }
    }

    if (decision.pendingChange) {
      const pc = decision.pendingChange;
      if (!itemIds.has(pc.targetItemId)) {
        return fail(
          "INVALID_REFERENCE",
          `Decision "${decision.id}" pendingChange references unknown targetItemId "${pc.targetItemId}".`
        );
      }
      if (!decision.options.some((opt) => opt.id === pc.acceptOptionId)) {
        return fail(
          "INVALID_REFERENCE",
          `Decision "${decision.id}" pendingChange references unknown acceptOptionId "${pc.acceptOptionId}".`
        );
      }
      const propEvCheck = validateEvidenceList(
        sourceMap,
        pc.proposalEvidence,
        `Decision "${decision.id}" pendingChange proposal`
      );
      if (!propEvCheck.ok) return propEvCheck;
      if (pc.confirmationEvidence) {
        const confEvCheck = validateEvidenceList(
          sourceMap,
          pc.confirmationEvidence,
          `Decision "${decision.id}" pendingChange confirmation`
        );
        if (!confEvCheck.ok) return confEvCheck;
      }
      if (pc.authorization) {
        const auth = pc.authorization;
        if (auth.decisionId !== decision.id || auth.pendingChangeId !== pc.id) {
          return fail(
            "INVALID_REFERENCE",
            `PendingChange "${pc.id}" authorization binding does not match owning decision/pendingChange.`
          );
        }
        if (auth.operationFingerprint !== fingerprintOperation(pc.operation)) {
          return fail(
            "INVALID_TRANSITION",
            `PendingChange "${pc.id}" authorization binding operation fingerprint does not match current operation.`
          );
        }
        const authEvCheck = validateEvidenceList(
          sourceMap,
          auth.evidence,
          `Decision "${decision.id}" pendingChange authorization`
        );
        if (!authEvCheck.ok) return authEvCheck;
      }
    }
  }

  // 4. Validate dependencies: trigger, option, and effect targets.
  for (const dependency of state.dependencies) {
    const trigger = decisionMap.get(dependency.triggerDecisionId);
    if (!trigger) {
      return fail(
        "INVALID_REFERENCE",
        `Dependency "${dependency.id}" references unknown triggerDecisionId "${dependency.triggerDecisionId}".`
      );
    }

    if (!trigger.options.some((opt) => opt.id === dependency.condition.optionId)) {
      return fail(
        "INVALID_REFERENCE",
        `Dependency "${dependency.id}" references unknown optionId "${dependency.condition.optionId}" on decision "${trigger.id}".`
      );
    }

    for (const effect of dependency.effects) {
      const targetExists =
        effect.targetType === "item"
          ? itemIds.has(effect.targetId)
          : decisionIds.has(effect.targetId);
      if (!targetExists) {
        return fail(
          "INVALID_REFERENCE",
          `Dependency "${dependency.id}" effect references unknown ${effect.targetType} "${effect.targetId}".`
        );
      }
    }
  }

  // 5. Validate review flags.
  for (const flag of state.reviewFlags) {
    if (flag.itemId !== null && !itemIds.has(flag.itemId)) {
      return fail(
        "INVALID_REFERENCE",
        `ReviewFlag "${flag.id}" references unknown itemId "${flag.itemId}".`
      );
    }
  }

  // 6. Validate revision source references.
  for (const revision of state.revisions) {
    if (revision.sourceId !== null && !sourceMap.has(revision.sourceId)) {
      return fail(
        "INVALID_REFERENCE",
        `Revision "${revision.id}" references unknown sourceId "${revision.sourceId}".`
      );
    }
  }

  return ok(state, unique(warnings));
}
