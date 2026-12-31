import type { Decision, DetectedGap, ProjectState } from "@/lib/contracts";
import { prioritizeDecisions } from "./scopeguard";
import {
  getTemplatesForDomain,
  inferProjectDomain,
} from "./templates/domains";
import type { DecisionTemplate } from "./templates/types";

function projectContextText(project: ProjectState): string {
  const parts: string[] = [project.title];
  for (const source of project.sources) {
    parts.push(source.text);
  }
  for (const item of project.items) {
    if (item.lifecycle !== "superseded" && item.commitment !== "excluded") {
      parts.push(item.title, item.description);
    }
  }
  return parts.join("\n");
}

function decisionCoveredByExisting(
  template: DecisionTemplate,
  decisions: readonly Decision[]
): boolean {
  return decisions.some((decision) => {
    if (decision.id === template.key) return true;
    const text = `${decision.title} ${decision.question}`;
    return template.coveredBy.test(text);
  });
}

/**
 * Evaluates which domain-aware decision templates are applicable and not yet
 * covered by any existing decision (open, resolved, or deactivated).
 */
export function getMissingTemplates(project: ProjectState): DecisionTemplate[] {
  const context = projectContextText(project);
  const domain = inferProjectDomain(context);
  const templates = getTemplatesForDomain(domain);

  return templates.filter((template) => {
    if (template.contextRequired && !template.contextRequired.test(context)) {
      return false;
    }
    if (template.excludedBy && template.excludedBy.test(context)) {
      return false;
    }
    if (decisionCoveredByExisting(template, project.decisions)) {
      return false;
    }
    return true;
  });
}

/**
 * Creates canonical open `missing`-origin Decision records for any applicable
 * template not yet covered in `project`. Never reopens resolved decisions or
 * reactivates deactivated decisions.
 */
export function buildMissingDecisionsFromTemplates(
  project: ProjectState
): Decision[] {
  const existingIds = new Set(project.decisions.map((d) => d.id));
  const missing = getMissingTemplates(project);

  return missing
    .filter((template) => !existingIds.has(template.key))
    .map((template) => ({
      id: template.key,
      title: template.title,
      question: template.question,
      linkedItemIds: [],
      evidence: [],
      origin: "missing" as const,
      impact: template.impact,
      status: "open" as const,
      options: template.options.map((option, idx) => ({
        id: `${template.key}.opt_${idx + 1}`,
        label: option.label,
      })),
      answer: null,
    }));
}

/**
 * Detects gaps in a ProjectState deterministically and idempotently:
 * - Active items missing evidence.
 * - Open decisions prioritized via ScopeGuard.
 * - Active, non-excluded items marked `under-specified`.
 * - Applicable domain-aware decision templates not yet covered.
 *
 * Does not mutate state, reopen resolved decisions, or invent answers.
 */
export function detectGaps(project: ProjectState): DetectedGap[] {
  const gaps: DetectedGap[] = [];
  const activeItems = project.items.filter(
    (item) => item.lifecycle === "active"
  );

  for (const item of activeItems) {
    if (item.evidence.length === 0) {
      gaps.push({
        kind: "missing-evidence",
        recordId: item.id,
        message: `No verified client evidence quote for item: ${item.title}`,
      });
    }
  }

  const openDecisions = prioritizeDecisions(
    project.decisions.filter((decision) => decision.status === "open")
  );
  for (const decision of openDecisions) {
    gaps.push({
      kind: "unresolved-decision",
      recordId: decision.id,
      message: decision.question,
    });
  }

  for (const item of activeItems) {
    if (
      item.specStatus === "under-specified" &&
      item.commitment !== "excluded"
    ) {
      gaps.push({
        kind: "under-specified-item",
        recordId: item.id,
        message: `Item needs additional specification details: ${item.title}`,
      });
    }
  }

  for (const template of getMissingTemplates(project)) {
    gaps.push({
      kind: "unresolved-decision",
      recordId: template.key,
      message: template.question,
    });
  }

  return gaps;
}
