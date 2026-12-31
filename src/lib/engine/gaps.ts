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

const CONCRETE_DATE_OR_DURATION =
  /\b(?:\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|\d+\s+(?:business\s+)?(?:days?|weeks?|months?))\b/i;
const DEADLINE_CUE =
  /\b(?:deadline|launch(?:\s+date)?|due(?:\s+date)?|deliver(?:y|able)?\s+(?:date|by)|turnaround|complete(?:d|ion)?\s+by)\b/i;
const VAGUE_DEADLINE = /\b(?:asap|as\s+soon\s+as\s+possible|soon|tbd|flexible)\b/i;

const BUDGET_CUE = /\b(?:budget|cost|price\s+cap|fixed\s+price|quote\s+cap)\b/i;
const MONEY_AMOUNT =
  /(?:[\$£€₹]\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s*(?:usd|eur|gbp|inr|rs\.?|dollars?|rupees?)\b)/i;
const APPROX_MARKER =
  /\b(?:around|approx(?:imately)?|roughly|about|maybe|est(?:imated)?\.?)\b|~/i;

function itemText(item: ProjectState["items"][number]): string {
  return `${item.title} ${item.description}`;
}

function isEstablishedConfirmedItem(
  item: ProjectState["items"][number]
): boolean {
  return (
    item.lifecycle === "active" &&
    item.commitment === "confirmed" &&
    item.specStatus === "actionable" &&
    item.evidence.length > 0
  );
}

function hasExplicitDeadlineInItems(project: ProjectState): boolean {
  return project.items.some((item) => {
    if (!isEstablishedConfirmedItem(item)) return false;
    const text = itemText(item);
    return (
      DEADLINE_CUE.test(text) &&
      CONCRETE_DATE_OR_DURATION.test(text) &&
      !VAGUE_DEADLINE.test(text)
    );
  });
}

function hasExplicitBudgetInItems(project: ProjectState): boolean {
  return project.items.some((item) => {
    if (!isEstablishedConfirmedItem(item)) return false;
    const text = itemText(item);
    return (
      BUDGET_CUE.test(text) &&
      MONEY_AMOUNT.test(text) &&
      !APPROX_MARKER.test(text)
    );
  });
}

function hasApproximateBudgetInItems(project: ProjectState): boolean {
  return project.items.some((item) => {
    if (
      item.lifecycle !== "active" ||
      item.commitment === "excluded" ||
      item.evidence.length === 0
    ) {
      return false;
    }
    const text = itemText(item);
    return (
      BUDGET_CUE.test(text) &&
      MONEY_AMOUNT.test(text) &&
      APPROX_MARKER.test(text)
    );
  });
}

/**
 * Evaluates which domain-aware decision templates are applicable and not yet
 * covered by any existing decision (open, resolved, or deactivated) or
 * established confirmed requirement.
 */
export function getMissingTemplates(project: ProjectState): DecisionTemplate[] {
  const context = projectContextText(project);
  const domain = inferProjectDomain(context);
  const templates = getTemplatesForDomain(domain);
  const explicitDeadline = hasExplicitDeadlineInItems(project);
  const explicitBudget = hasExplicitBudgetInItems(project);
  const approxBudget = !explicitBudget && hasApproximateBudgetInItems(project);

  return templates
    .filter((template) => {
      if (template.contextRequired && !template.contextRequired.test(context)) {
        return false;
      }
      if (template.excludedBy && template.excludedBy.test(context)) {
        return false;
      }
      if (decisionCoveredByExisting(template, project.decisions)) {
        return false;
      }
      if (
        (template.key === "general.deadline" ||
          template.key === "video.turnaround") &&
        explicitDeadline
      ) {
        return false;
      }
      if (template.key === "general.budget" && explicitBudget) {
        return false;
      }
      return true;
    })
    .map((template) => {
      if (template.key === "general.budget" && approxBudget) {
        return {
          ...template,
          title: "Confirm approximate budget boundary",
          question:
            "An approximate budget was mentioned; confirm the exact budget cap and whether it includes taxes or third-party costs.",
        };
      }
      return template;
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
