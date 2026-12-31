import type { Decision, DecisionImpact, DecisionStatus } from "@/lib/contracts";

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
 */
export function getOpenQuoteBlockers(
  decisions: readonly Decision[]
): Decision[] {
  return prioritizeDecisions(
    decisions.filter(
      (decision) =>
        decision.status === "open" && decision.impact === "quote-blocking"
    )
  );
}
