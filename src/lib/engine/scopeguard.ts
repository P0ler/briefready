import type {
  Decision,
  DecisionImpact,
  DecisionStatus,
  Item,
} from "@/lib/contracts";

const STATUS_RANK: Record<DecisionStatus, number> = {
  open: 0,
  resolved: 1,
  deactivated: 2,
};

const IMPACT_RANK: Record<DecisionImpact, number> = {
  "quote-blocking": 0,
  "effort-shaping": 1,
  detail: 2,
};

/**
 * Shared predicate determining whether an open decision remains relevant to
 * current active/reactivable project scope.
 *
 * - Decisions with pending authorization changes remain relevant.
 * - Unlinked decisions remain relevant.
 * - Decisions linked to at least one non-superseded item (including
 *   dependency-`inactive` items that can be reactivated) remain relevant.
 * - Decisions whose linked items are ALL `superseded` are retired from active
 *   questions and quote-blocker readiness while staying preserved in history.
 */
export function isDecisionRelevantToCurrentScope(
  decision: Decision,
  items: readonly Item[]
): boolean {
  if (decision.status !== "open") return false;
  if (decision.pendingChange?.status === "pending") return true;
  if (decision.linkedItemIds.length === 0) return true;
  const itemById = new Map(items.map((item) => [item.id, item]));
  return decision.linkedItemIds.some((id) => {
    const linked = itemById.get(id);
    return linked !== undefined && linked.lifecycle !== "superseded";
  });
}

/**
 * ScopeGuard deterministic decision prioritization.
 *
 * Orders unresolved (`open`) decisions ahead of resolved/deactivated ones,
 * and orders within each group by impact:
 * `quote-blocking` -> `effort-shaping` -> `detail`.
 *
 * Stable: equal-priority decisions retain their original relative order.
 * Non-mutating: always returns a new array and preserves all decision fields.
 */
export function prioritizeDecisions(
  decisions: readonly Decision[]
): Decision[] {
  return [...decisions].sort((a, b) => {
    const statusDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
    if (statusDiff !== 0) return statusDiff;
    return IMPACT_RANK[a.impact] - IMPACT_RANK[b.impact];
  });
}

/**
 * Returns genuinely open, quotation-blocking decisions in stable order.
 * When `items` is supplied, excludes decisions linked exclusively to
 * superseded items via the shared `isDecisionRelevantToCurrentScope` predicate.
 */
export function getOpenQuoteBlockers(
  decisions: readonly Decision[],
  items?: readonly Item[]
): Decision[] {
  return prioritizeDecisions(
    decisions.filter((decision) => {
      if (decision.status !== "open" || decision.impact !== "quote-blocking") {
        return false;
      }
      if (items !== undefined) {
        return isDecisionRelevantToCurrentScope(decision, items);
      }
      return true;
    })
  );
}
