import type {
  EngineResult,
  Item,
  ProjectArtifacts,
  ProjectState,
} from "@/lib/contracts";
import { validateProjectState } from "./integrity";
import { prioritizeDecisions } from "./scopeguard";
import {
  canBeClientConfirmed,
  detectContextualSignals,
  extractNormalizedAmounts,
  getBudgetConflictStatus,
  hasExactEvidenceSpan,
  isAdequateItemEvidence,
  isScopeGatingConditionalSentence,
  ok,
  sentenceContextAround,
} from "./shared";

function formatBriefSection(heading: string, lines: readonly string[]): string[] {
  if (lines.length === 0) return [];
  return [[heading, ...lines.map((line) => `- ${line}`)].join("\n")];
}

function itemLabel(item: Item): string {
  if (item.specStatus === "under-specified" && item.commitment !== "excluded") {
    return `${item.title} (To be confirmed: implementation details)`;
  }
  return item.title;
}

/**
 * Compiles deterministic, plain-text ProjectArtifacts from a single validated
 * ProjectState. Non-mutating, zero network/AI/storage calls.
 *
 * Safeguards:
 * - Only active, reviewed, `client-quoted`, evidence-verified `confirmed` items
 *   enter the agreed checklist.
 * - `builder-edited` items never silently appear as client-agreed commitments,
 *   even if they retain old evidence or are marked `reviewed`.
 * - Tentative, pending-review, excluded, inactive, and superseded items never
 *   enter agreed deliverables.
 * - Recommendations remain isolated from client scope.
 */
const STALE_RECOMMENDATION_RULES: ReadonlyArray<{
  scopePattern: RegExp;
  recPattern: RegExp;
  label: string;
}> = [
  {
    scopePattern:
      /\b(?:no|without|don'?t\s+need|not\s+needed|exclude[ds]?)\s+(?:an?\s+)?online\s+payment(?:\s+gateway|\s+processing)?\b/i,
    recPattern: /\b(?:payment\s+processing|payment\s+gateway)\b/i,
    label: "online payment processing",
  },
  {
    scopePattern: /\bphoto\s+gallery\b/i,
    recPattern: /\b(?:photo\s+gallery|gallery\s+images?)\b/i,
    label: "photo gallery",
  },
];

function findStaleRecommendationWarnings(
  state: ProjectState
): { warnings: string[]; staleIds: Set<string> } {
  const warnings: string[] = [];
  const staleIds = new Set<string>();

  const inactiveOrExcluded = state.items.filter(
    (item) =>
      item.lifecycle === "superseded" ||
      item.lifecycle === "inactive" ||
      item.commitment === "excluded"
  );
  const activeNegatedItems = state.items.filter(
    (item) =>
      item.lifecycle === "active" &&
      /\b(?:no|without|don'?t\s+need|not\s+needed|exclude[ds]?)\s+(?:an?\s+)?online\s+payment/i.test(
        `${item.title} ${item.description}`
      )
  );

  for (const rec of state.recommendations) {
    if (rec.status === "dismissed") continue;
    const recText = `${rec.title} ${rec.description}`;
    for (const rule of STALE_RECOMMENDATION_RULES) {
      if (!rule.recPattern.test(recText)) continue;
      const matchesScope =
        inactiveOrExcluded.some((item) =>
          rule.scopePattern.test(`${item.title} ${item.description}`)
        ) ||
        activeNegatedItems.some((item) =>
          rule.scopePattern.test(`${item.title} ${item.description}`)
        );
      if (matchesScope) {
        staleIds.add(rec.id);
        warnings.push(
          `Recommendation "${rec.title}" references "${rule.label}", which is excluded or superseded in current scope. Review before sharing.`
        );
        break;
      }
    }
  }
  return { warnings, staleIds };
}

export function compileArtifacts(
  project: ProjectState
): EngineResult<ProjectArtifacts> {
  const validated = validateProjectState(project);
  if (!validated.ok) {
    return validated;
  }

  const state = validated.value;
  const sourceMap = new Map(state.sources.map((s) => [s.id, s]));
  const activeItems = state.items.filter((item) => item.lifecycle === "active");

  // Conflicting budget items stay excluded from agreed scope while the conflict
  // decision is open OR after it is resolved in favor of a competing amount.
  const conflictingBudgetEntries = activeItems
    .map((item) => ({ item, conflict: getBudgetConflictStatus(item, state) }))
    .filter((entry) => entry.conflict !== "none");
  const conflictingIds = new Set(conflictingBudgetEntries.map((e) => e.item.id));
  const unresolvedBudgetItems = conflictingBudgetEntries
    .filter((e) => e.conflict === "unresolved")
    .map((e) => e.item);
  const supersededBudgetItems = conflictingBudgetEntries
    .filter((e) => e.conflict === "superseded")
    .map((e) => e.item);

  // Evidence-adequacy gate: items backed ONLY by non-informative evidence
  // (e.g., single-letter "a", punctuation, stopwords, mid-word fragments)
  // cannot become client-confirmed deliverables even after ordinary review.
  const hasAdequateEvidence = (item: Item): boolean =>
    item.evidence.some((ev) => {
      const source = sourceMap.get(ev.sourceId);
      return source !== undefined && isAdequateItemEvidence(ev, source);
    });
  const inadequateEvidenceItems = activeItems.filter(
    (item) =>
      !conflictingIds.has(item.id) &&
      item.reviewStatus === "reviewed" &&
      item.commitment === "confirmed" &&
      item.provenance === "client-quoted" &&
      canBeClientConfirmed(item, sourceMap) &&
      !hasAdequateEvidence(item)
  );
  const inadequateIds = new Set(inadequateEvidenceItems.map((i) => i.id));

  // Scope-gating conditional & unresolved uncertainty gate: items whose latest
  // supporting client sentence is a scope-gating condition or uncertainty cue
  // (English or bounded Hinglish) cannot become agreed commitments via ordinary
  // review alone.
  const hasUnresolvedScopeConditionOrUncertainty = (item: Item): boolean => {
    const latestEv = item.evidence[item.evidence.length - 1];
    if (!latestEv) return false;
    const source = sourceMap.get(latestEv.sourceId);
    if (!source) return false;
    const ctx = sentenceContextAround(source.text, latestEv.start, latestEv.end);
    if (isScopeGatingConditionalSentence(ctx)) return true;
    return detectContextualSignals(ctx).some((s) => s.kind === "uncertainty");
  };
  const conditionalScopeItems = activeItems.filter(
    (item) =>
      !conflictingIds.has(item.id) &&
      !inadequateIds.has(item.id) &&
      item.reviewStatus === "reviewed" &&
      item.commitment === "confirmed" &&
      item.provenance === "client-quoted" &&
      canBeClientConfirmed(item, sourceMap) &&
      hasUnresolvedScopeConditionOrUncertainty(item)
  );
  const conditionalIds = new Set(conditionalScopeItems.map((i) => i.id));

  // Eligible client-confirmed deliverables
  const confirmedClientItems = activeItems.filter(
    (item) =>
      !conflictingIds.has(item.id) &&
      !inadequateIds.has(item.id) &&
      !conditionalIds.has(item.id) &&
      item.reviewStatus === "reviewed" &&
      item.commitment === "confirmed" &&
      item.provenance === "client-quoted" &&
      canBeClientConfirmed(item, sourceMap)
  );

  // Builder-edited proposals (kept strictly distinct from client-quoted commitments)
  const builderProposals = activeItems.filter(
    (item) =>
      item.provenance === "builder-edited" && item.commitment !== "excluded"
  );

  // Pending-review client-quoted items
  const pendingReview = activeItems.filter(
    (item) =>
      !conflictingIds.has(item.id) &&
      item.provenance === "client-quoted" &&
      item.reviewStatus === "pending" &&
      item.commitment !== "excluded"
  );

  // Tentative client-quoted items (reviewed, not yet confirmed)
  const tentativeItems = activeItems.filter(
    (item) =>
      !conflictingIds.has(item.id) &&
      item.provenance === "client-quoted" &&
      item.reviewStatus === "reviewed" &&
      item.commitment === "tentative"
  );

  // Explicit exclusions with verified evidence
  const exclusions = activeItems.filter(
    (item) =>
      item.commitment === "excluded" && canBeClientConfirmed(item, sourceMap)
  );

  // Open decisions prioritized by ScopeGuard
  const openDecisions = prioritizeDecisions(
    state.decisions.filter((decision) => decision.status === "open")
  );

  const staleRecs = findStaleRecommendationWarnings(state);

  // Detect resolved budget-conflict decisions so an evidence-backed winning
  // amount (e.g., INR 40,000) becomes authoritative scope, while a manual
  // resolution WITHOUT client evidence is never treated as a client commitment.
  const confirmedBudgetDecisions: string[] = [];
  const manualBudgetDecisionsPendingClient: string[] = [];
  for (const decision of state.decisions) {
    if (decision.status !== "resolved" || !decision.answer) continue;
    if (decision.origin !== "ambiguity" && decision.origin !== "tension") continue;
    const optionAmounts = new Set<string>();
    for (const opt of decision.options) {
      for (const amt of extractNormalizedAmounts(opt.label)) optionAmounts.add(amt);
    }
    if (optionAmounts.size < 2) continue;
    const answerAmounts = extractNormalizedAmounts(decision.answer.text);
    if (answerAmounts.length === 0) continue;

    const alreadyConfirmed = confirmedClientItems.some((item) => {
      const itemAmounts = extractNormalizedAmounts(`${item.title} ${item.description}`);
      return answerAmounts.some((amt) => itemAmounts.includes(amt));
    });
    if (alreadyConfirmed) continue;

    const hasVerifiedEvidence =
      decision.answer.evidence.length > 0 &&
      decision.answer.evidence.every((ev) => {
        const source = sourceMap.get(ev.sourceId);
        return source !== undefined && hasExactEvidenceSpan(source, ev);
      });

    if (hasVerifiedEvidence) {
      confirmedBudgetDecisions.push(`Budget is ${decision.answer.text}`);
    } else {
      manualBudgetDecisionsPendingClient.push(
        `Budget set to ${decision.answer.text} [awaiting client evidence]`
      );
    }
  }

  const briefSections: string[] = [
    state.title,
    ...formatBriefSection(
      "Confirmed client commitments",
      [...confirmedClientItems.map(itemLabel), ...confirmedBudgetDecisions]
    ),
    ...formatBriefSection(
      "Pending client confirmation (resolved without client evidence)",
      manualBudgetDecisionsPendingClient
    ),
    ...formatBriefSection(
      "Conditional scope (pending confirmation)",
      conditionalScopeItems.map((item) => `${item.title} [conditional scope]`)
    ),
    ...formatBriefSection(
      "Pending adequate client evidence (not agreed)",
      inadequateEvidenceItems.map((item) => `${item.title} [insufficient evidence quote]`)
    ),
    ...formatBriefSection(
      "Conflicting commitments (pending resolution)",
      unresolvedBudgetItems.map((item) => `${item.title} [conflict unresolved]`)
    ),
    ...formatBriefSection(
      "Superseded conflicting commitments (not agreed)",
      supersededBudgetItems.map(
        (item) => `${item.title} [superseded by resolved budget conflict]`
      )
    ),
    ...formatBriefSection(
      "Pending review (not yet agreed)",
      pendingReview.map((item) => `${itemLabel(item)} [pending review]`)
    ),
    ...formatBriefSection(
      "Tentative requirements (To be confirmed)",
      tentativeItems.map((item) => `${item.title} (To be confirmed)`)
    ),
    ...formatBriefSection(
      "Builder-added or edited proposals (not client-confirmed)",
      builderProposals.map((item) => `${item.title} [builder-edited]`)
    ),
    ...formatBriefSection(
      "Explicit exclusions",
      exclusions.map((item) => item.title)
    ),
    ...formatBriefSection(
      "Open clarification questions (To be confirmed)",
      openDecisions.map((decision) => `[${decision.impact}] ${decision.question}`)
    ),
    ...formatBriefSection(
      "Recommendations (separate from client scope)",
      state.recommendations.map((rec) =>
        staleRecs.staleIds.has(rec.id)
          ? `${rec.title} (${rec.status}) [needs review against updated scope]`
          : `${rec.title} (${rec.status})`
      )
    ),
  ];

  const artifacts: ProjectArtifacts = {
    brief: briefSections.join("\n\n"),
    checklist: confirmedClientItems.map((item) => ({
      itemId: item.id,
      text: itemLabel(item),
    })),
    questions: openDecisions.map((decision) => ({
      decisionId: decision.id,
      text: decision.question,
      impact: decision.impact,
    })),
    exclusions: exclusions.map((item) => ({
      itemId: item.id,
      text: item.title,
    })),
  };

  return ok(artifacts, [...validated.warnings, ...staleRecs.warnings]);
}
