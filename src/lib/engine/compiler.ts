import type {
  EngineResult,
  Item,
  ProjectArtifacts,
  ProjectState,
} from "@/lib/contracts";
import { validateProjectState } from "./integrity";
import { prioritizeDecisions } from "./scopeguard";
import { canBeClientConfirmed, ok } from "./shared";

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

  // Eligible client-confirmed deliverables
  const confirmedClientItems = activeItems.filter(
    (item) =>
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
      item.provenance === "client-quoted" &&
      item.reviewStatus === "pending" &&
      item.commitment !== "excluded"
  );

  // Tentative client-quoted items (reviewed, not yet confirmed)
  const tentativeItems = activeItems.filter(
    (item) =>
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

  const briefSections: string[] = [
    state.title,
    ...formatBriefSection(
      "Confirmed client commitments",
      confirmedClientItems.map(itemLabel)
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
      state.recommendations.map((rec) => `${rec.title} (${rec.status})`)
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

  return ok(artifacts, validated.warnings);
}
