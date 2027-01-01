import {
  ExtractionDraftSchema,
  SourceSchema,
  type EngineResult,
  type ExtractionDecisionCandidate,
  type ExtractionDecisionOptionCandidate,
  type ExtractionDependencyCandidate,
  type ExtractionDraft,
  type ExtractionItemCandidate,
  type ExtractionRecommendationCandidate,
  type ReviewFlag,
  type Source,
} from "@/lib/contracts";
import { verifyEvidenceWithRecovery } from "./evidence";
import {
  createSequentialIdFactory,
  detectContextualSignals,
  fail,
  isAdequateItemEvidence,
  ok,
  sentenceContextAround,
  unique,
} from "./shared";

function formatContextualWarning(
  kind: string,
  match: string,
  label: string
): string {
  switch (kind) {
    case "negation":
      return `Negation wording ("${match}") detected near "${label}". Confirm whether this requirement is excluded.`;
    case "uncertainty":
      return `Uncertainty wording ("${match}") detected near "${label}". Confirm before treating as agreed scope.`;
    case "conditional":
      return `Conditional wording ("${match}") detected near "${label}". Clarify what triggers this requirement.`;
    case "retraction":
      return `Retraction wording ("${match}") detected near "${label}". Confirm whether this requirement was withdrawn.`;
    default:
      return `Wording ("${match}") detected near "${label}". Verify interpretation before treating as agreed scope.`;
  }
}

function addContextualFlags(
  source: Source,
  itemId: string | null,
  label: string,
  spans: ReadonlyArray<{ start: number; end: number }>,
  pushFlag: (itemId: string | null, reason: string) => void,
  warnings: string[],
  options?: { isExcluded?: boolean }
): void {
  const seenKinds = new Set<string>();
  for (const span of spans) {
    const context = sentenceContextAround(source.text, span.start, span.end);
    for (const signal of detectContextualSignals(context)) {
      // Expected negation on an explicitly excluded item is noisy; still preserve
      // uncertainty, conditional, and retraction signals even on exclusions.
      if (options?.isExcluded && signal.kind === "negation") continue;
      if (seenKinds.has(signal.kind)) continue;
      seenKinds.add(signal.kind);
      const message = formatContextualWarning(signal.kind, signal.match, label);
      pushFlag(itemId, message);
      warnings.push(message);
    }
  }
}

/**
 * Validates untrusted AI extraction output against the approved Zod schema,
 * source evidence spans, temporary identifier uniqueness, and cross-references.
 *
 * Invalid candidates are quarantined into review flags and warnings rather than
 * promoted into authoritative scope. Contextual warning signals (negation,
 * uncertainty, conditional language, retraction) are flagged for review without
 * altering semantic meaning.
 */
export function validateExtraction(
  source: Source,
  draft: ExtractionDraft
): EngineResult<{
  draft: ExtractionDraft;
  reviewFlags: ReviewFlag[];
}> {
  const parsedSource = SourceSchema.safeParse(source);
  if (!parsedSource.success) {
    return fail("INVALID_SCHEMA", "Invalid source record for extraction validation.", {
      issues: parsedSource.error.issues,
    });
  }

  const parsedDraft = ExtractionDraftSchema.safeParse(draft);
  if (!parsedDraft.success) {
    return fail("INVALID_SCHEMA", "Extraction draft failed schema validation.", {
      issues: parsedDraft.error.issues,
    });
  }

  const originalSource = parsedSource.data;
  const input = parsedDraft.data;
  const nextFlagId = createSequentialIdFactory();
  const reviewFlags: ReviewFlag[] = [];
  const warnings: string[] = [];

  const pushFlag = (
    itemId: string | null,
    reason: string,
    kind: ReviewFlag["kind"] = "advisory"
  ) => {
    reviewFlags.push({
      id: nextFlagId("flag"),
      itemId,
      reason,
      status: "open",
      kind,
    });
  };

  // --- 1. Validate items ---
  const seenItemTempIds = new Set<string>();
  const validItems: ExtractionItemCandidate[] = [];

  for (const item of input.items) {
    if (seenItemTempIds.has(item.tempId)) {
      const msg = `Quarantined duplicate item candidate tempId "${item.tempId}" ("${item.title}").`;
      pushFlag(null, msg);
      warnings.push(msg);
      continue;
    }
    seenItemTempIds.add(item.tempId);

    if (item.title.trim().length === 0) {
      const msg = `Quarantined item candidate "${item.tempId}" with empty title.`;
      pushFlag(null, msg);
      warnings.push(msg);
      continue;
    }

    const evResult = verifyEvidenceWithRecovery(originalSource, item.evidenceQuotes);
    if (!evResult.ok) {
      return evResult;
    }

    if (evResult.value.verified.length === 0) {
      const msg = `Quarantined item candidate "${item.title}" (${item.tempId}): no verbatim unambiguous evidence quote matched the source.`;
      pushFlag(null, msg);
      warnings.push(msg);
      continue;
    }

    if (evResult.value.unmatchedQuotes.length > 0) {
      warnings.push(...evResult.warnings);
      pushFlag(
        item.tempId,
        `Some evidence quotes for "${item.title}" could not be verified and were discarded.`
      );
    } else if (evResult.warnings.length > 0) {
      warnings.push(...evResult.warnings);
      for (const warning of evResult.warnings) {
        pushFlag(item.tempId, warning);
      }
    }

    addContextualFlags(
      originalSource,
      item.tempId,
      item.title,
      evResult.value.verified,
      pushFlag,
      warnings,
      { isExcluded: item.commitment === "excluded" }
    );

    if (
      item.commitment !== "excluded" &&
      !evResult.value.verified.some((ev) =>
        isAdequateItemEvidence(ev, originalSource)
      )
    ) {
      const msg = `Evidence quote for "${item.title}" is too short or non-informative to support an agreed requirement. Provide a more specific client quote.`;
      pushFlag(item.tempId, msg);
      warnings.push(msg);
    }

    validItems.push({
      tempId: item.tempId,
      title: item.title,
      description: item.description,
      commitment: item.commitment,
      specStatus: item.specStatus,
      evidenceQuotes: unique(evResult.value.verified.map((ev) => ev.quote)),
      linkedDecisionTempIds: [...item.linkedDecisionTempIds],
    });
  }

  const survivingItemIds = new Set(validItems.map((item) => item.tempId));

  // --- 2. Validate decisions ---
  const seenDecisionTempIds = new Set<string>();
  const validDecisions: ExtractionDecisionCandidate[] = [];
  const decisionOptionIds = new Map<string, Set<string>>();

  for (const decision of input.decisions) {
    if (seenDecisionTempIds.has(decision.tempId)) {
      const msg = `Quarantined duplicate decision candidate tempId "${decision.tempId}" ("${decision.title}").`;
      pushFlag(null, msg);
      warnings.push(msg);
      continue;
    }
    seenDecisionTempIds.add(decision.tempId);

    if (decision.title.trim().length === 0 || decision.question.trim().length === 0) {
      const msg = `Quarantined decision candidate "${decision.tempId}" with empty title or question.`;
      pushFlag(null, msg);
      warnings.push(msg);
      continue;
    }

    const evResult = verifyEvidenceWithRecovery(originalSource, decision.evidenceQuotes);
    if (!evResult.ok) {
      return evResult;
    }

    if (evResult.value.unmatchedQuotes.length > 0) {
      warnings.push(...evResult.warnings);
      pushFlag(
        null,
        `Some evidence quotes for decision "${decision.title}" could not be verified and were discarded.`
      );
    } else if (evResult.warnings.length > 0) {
      warnings.push(...evResult.warnings);
      for (const warning of evResult.warnings) {
        pushFlag(null, warning);
      }
    }

    addContextualFlags(
      originalSource,
      null,
      decision.title,
      evResult.value.verified,
      pushFlag,
      warnings
    );

    const seenOptionIds = new Set<string>();
    const validOptions: ExtractionDecisionOptionCandidate[] = [];
    for (const option of decision.options) {
      if (seenOptionIds.has(option.tempId)) {
        const msg = `Dropped duplicate option tempId "${option.tempId}" on decision "${decision.tempId}".`;
        pushFlag(null, msg);
        warnings.push(msg);
        continue;
      }
      if (option.label.trim().length === 0) {
        const msg = `Dropped option "${option.tempId}" with empty label on decision "${decision.tempId}".`;
        pushFlag(null, msg);
        warnings.push(msg);
        continue;
      }
      seenOptionIds.add(option.tempId);
      validOptions.push({ tempId: option.tempId, label: option.label });
    }

    decisionOptionIds.set(decision.tempId, seenOptionIds);
    validDecisions.push({
      tempId: decision.tempId,
      title: decision.title,
      question: decision.question,
      linkedItemTempIds: [...decision.linkedItemTempIds],
      evidenceQuotes: unique(evResult.value.verified.map((ev) => ev.quote)),
      origin: decision.origin,
      impact: decision.impact,
      options: validOptions,
    });
  }

  const survivingDecisionIds = new Set(validDecisions.map((d) => d.tempId));

  // --- 3. Filter dangling item <-> decision references ---
  const normalizedItems = validItems.map((item) => {
    const kept = unique(
      item.linkedDecisionTempIds.filter((id) => {
        if (survivingDecisionIds.has(id)) return true;
        const msg = `Removed dangling decision reference "${id}" from item "${item.tempId}".`;
        pushFlag(item.tempId, msg);
        warnings.push(msg);
        return false;
      })
    );
    return { ...item, linkedDecisionTempIds: kept };
  });

  const normalizedDecisions = validDecisions.map((decision) => {
    const kept = unique(
      decision.linkedItemTempIds.filter((id) => {
        if (survivingItemIds.has(id)) return true;
        const msg = `Removed dangling item reference "${id}" from decision "${decision.tempId}".`;
        pushFlag(null, msg);
        warnings.push(msg);
        return false;
      })
    );
    return { ...decision, linkedItemTempIds: kept };
  });

  // --- 4. Validate dependencies ---
  const validDependencies: ExtractionDependencyCandidate[] = [];

  for (const dependency of input.dependencies) {
    if (!survivingDecisionIds.has(dependency.triggerDecisionTempId)) {
      const msg = `Quarantined dependency rule: trigger decision "${dependency.triggerDecisionTempId}" does not exist.`;
      pushFlag(null, msg);
      warnings.push(msg);
      continue;
    }

    const options = decisionOptionIds.get(dependency.triggerDecisionTempId);
    if (!options || !options.has(dependency.condition.optionTempId)) {
      const msg = `Quarantined dependency rule on "${dependency.triggerDecisionTempId}": option "${dependency.condition.optionTempId}" does not exist.`;
      pushFlag(null, msg);
      warnings.push(msg);
      continue;
    }

    const validEffects = dependency.effects.filter((effect) => {
      const exists =
        effect.targetType === "item"
          ? survivingItemIds.has(effect.targetTempId)
          : survivingDecisionIds.has(effect.targetTempId);
      if (!exists) {
        const msg = `Dropped dangling dependency effect targeting ${effect.targetType} "${effect.targetTempId}".`;
        pushFlag(null, msg);
        warnings.push(msg);
      }
      return exists;
    });

    if (validEffects.length === 0) {
      const msg = `Quarantined dependency rule on "${dependency.triggerDecisionTempId}": no valid target effects remained.`;
      pushFlag(null, msg);
      warnings.push(msg);
      continue;
    }

    validDependencies.push({
      triggerDecisionTempId: dependency.triggerDecisionTempId,
      condition: { ...dependency.condition },
      effects: validEffects.map((effect) => ({ ...effect })),
    });
  }

  // --- 5. Validate recommendations (strictly isolated from items) ---
  const validRecommendations: ExtractionRecommendationCandidate[] = [];

  for (const recommendation of input.recommendations) {
    if (
      recommendation.title.trim().length === 0 ||
      recommendation.description.trim().length === 0
    ) {
      const msg = `Quarantined recommendation candidate with empty title or description.`;
      pushFlag(null, msg);
      warnings.push(msg);
      continue;
    }
    validRecommendations.push({
      title: recommendation.title,
      description: recommendation.description,
      category: recommendation.category,
    });
  }

  return ok(
    {
      draft: {
        projectTitle: input.projectTitle,
        items: normalizedItems,
        decisions: normalizedDecisions,
        dependencies: validDependencies,
        recommendations: validRecommendations,
      },
      reviewFlags,
    },
    warnings
  );
}
