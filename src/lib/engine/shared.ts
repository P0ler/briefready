import type {
  EngineErrorCode,
  EngineResult,
  Evidence,
  Item,
  ItemProvenance,
  Source,
} from "@/lib/contracts";

export type ContextualSignalKind =
  | "negation"
  | "uncertainty"
  | "conditional"
  | "retraction";

export interface ContextualSignal {
  kind: ContextualSignalKind;
  match: string;
}

const CONTEXTUAL_SIGNAL_PATTERNS: ReadonlyArray<{
  kind: ContextualSignalKind;
  pattern: RegExp;
}> = [
  {
    kind: "retraction",
    pattern:
      /\b(?:actually|instead|never\s*mind|scratch\s+that|ignore\s+that|forget\s+that|no\s+longer|changed\s+our\s+mind|drop\s+the|cancel\s+the)\b/i,
  },
  {
    kind: "uncertainty",
    pattern:
      /\b(?:maybe|might|perhaps|possibly|not\s+sure|unsure|haven't\s+decided|havent\s+decided|undecided|tbd|to\s+be\s+confirmed|probably|hopefully)\b/i,
  },
  {
    kind: "conditional",
    pattern:
      /\b(?:if|unless|depending\s+on|only\s+when|assuming|provided\s+that|in\s+case|whether)\b/i,
  },
  {
    kind: "negation",
    pattern:
      /\b(?:no|not|never|don't|do\s+not|without|exclude|excluding|skip|none)\b/i,
  },
];

export function ok<T>(value: T, warnings: string[] = []): EngineResult<T> {
  return { ok: true, value, warnings };
}

export function fail<T = never>(
  code: EngineErrorCode,
  message: string,
  details?: Record<string, unknown>
): EngineResult<T> {
  return {
    ok: false,
    error: details ? { code, message, details } : { code, message },
  };
}

export function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

/**
 * Checks whether an Evidence record points to an exact UTF-16 span
 * in the referenced Source text (inclusive start, exclusive end).
 */
export function hasExactEvidenceSpan(
  source: Source,
  evidence: Evidence
): boolean {
  if (evidence.sourceId !== source.id) return false;
  if (!Number.isInteger(evidence.start) || !Number.isInteger(evidence.end)) {
    return false;
  }
  if (evidence.start < 0 || evidence.end <= evidence.start) return false;
  if (evidence.end > source.text.length) return false;
  if (evidence.quote.length === 0) return false;
  return source.text.slice(evidence.start, evidence.end) === evidence.quote;
}

function isSentenceBoundary(text: string, index: number): boolean {
  const ch = text.charAt(index);
  if (ch === "\n" || ch === "!" || ch === "?") return true;
  if (ch === ".") {
    // Do not split on decimals (e.g., 1,250.50) or abbreviations lacking following space/end.
    const next = text.charAt(index + 1);
    return next === "" || /\s/.test(next);
  }
  return false;
}

/**
 * Extracts the surrounding sentence span for contextual warning checks
 * without altering the original source text.
 */
export function sentenceContextAround(
  text: string,
  start: number,
  end: number
): string {
  const safeStart = Math.max(0, start);
  const safeEnd = Math.min(text.length, Math.max(safeStart, end));
  let from = safeStart;
  while (from > 0 && !isSentenceBoundary(text, from - 1)) {
    from--;
  }
  // If the quote itself ends with sentence punctuation, stop before crossing into the next sentence.
  if (safeEnd > safeStart && isSentenceBoundary(text, safeEnd - 1)) {
    return text.slice(from, safeEnd);
  }
  let to = safeEnd;
  while (to < text.length && !isSentenceBoundary(text, to)) {
    to++;
  }
  return text.slice(from, to);
}

/**
 * Detects linguistic/contextual signals (negation, uncertainty, conditional
 * language, retraction) to surface for human review. Does not determine
 * semantic truth.
 */
export function detectContextualSignals(text: string): ContextualSignal[] {
  const signals: ContextualSignal[] = [];
  for (const { kind, pattern } of CONTEXTUAL_SIGNAL_PATTERNS) {
    const match = pattern.exec(text);
    if (match) {
      signals.push({ kind, match: match[0] });
    }
  }
  return signals;
}

export function createSequentialIdFactory(): (prefix: string) => string {
  const counters = new Map<string, number>();
  return (prefix: string) => {
    const next = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, next);
    return `${prefix}_${next}`;
  };
}

/**
 * Returns true only when an item has non-empty evidence whose spans match the
 * referenced source texts verbatim. Neither `builder-edited` provenance nor
 * `reviewStatus: "reviewed"` establishes client agreement on its own.
 */
export function canBeClientConfirmed(
  item: Pick<Item, "evidence">,
  sourceMap: ReadonlyMap<string, Source>
): boolean {
  if (item.evidence.length === 0) return false;
  return item.evidence.every((ev) => {
    const source = sourceMap.get(ev.sourceId);
    return source !== undefined && hasExactEvidenceSpan(source, ev);
  });
}

const BUDGET_CONFLICT_CUE =
  /\b(?:budget|price\s+cap|fixed\s+price|quote\s+cap|max(?:imum)?\s+spend|cost\s+cap)\b/i;
const CONFLICT_MONEY_AMOUNT =
  /(?:(?:[\$£€₹]|\b(?:inr|usd|eur|gbp|rs\.?))\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:k|m|lakhs?|lacs?)\b)?|\d[\d,]*(?:\.\d+)?(?:\s*(?:k|m|lakhs?|lacs?))?\s*(?:inr|usd|eur|gbp|rs\.?|dollars?|rupees?)\b)/gi;

export function extractNormalizedAmounts(text: string): string[] {
  const matches = text.match(CONFLICT_MONEY_AMOUNT) ?? [];
  return [
    ...new Set(matches.map((m) => m.toLowerCase().replace(/\s+/g, " ").trim())),
  ];
}

export type BudgetConflictStatus = "none" | "unresolved" | "superseded";

/**
 * Classifies whether an active `confirmed` budget item is blocked by a linked
 * ambiguity/tension decision presenting >=2 competing money amounts:
 * - `"unresolved"`: the conflict decision is still `open`.
 * - `"superseded"`: the conflict decision was `resolved` in favor of a
 *   different money amount than this item states.
 * - `"none"`: no conflict, or resolved in favor of this item's amount.
 *
 * Conservative by design: does NOT affect non-budget items, `"missing"`
 * inclusion/tax decisions, or fixed budgets with unresolved implementation details.
 */
export function getBudgetConflictStatus(
  item: Item,
  state: Pick<import("@/lib/contracts").ProjectState, "items" | "decisions">
): BudgetConflictStatus {
  if (item.lifecycle !== "active" || item.commitment !== "confirmed") {
    return "none";
  }
  const text = `${item.title} ${item.description}`;
  const itemAmounts = extractNormalizedAmounts(text);
  if (!BUDGET_CONFLICT_CUE.test(text) || itemAmounts.length === 0) {
    return "none";
  }

  for (const decision of state.decisions) {
    if (decision.origin !== "ambiguity" && decision.origin !== "tension") {
      continue;
    }
    const isLinked =
      item.linkedDecisionIds.includes(decision.id) ||
      decision.linkedItemIds.includes(item.id);
    if (!isLinked) continue;

    const amounts = new Set<string>();
    for (const option of decision.options) {
      for (const a of extractNormalizedAmounts(option.label)) amounts.add(a);
    }
    if (amounts.size < 2) {
      for (const other of state.items) {
        if (other.lifecycle !== "active" || other.commitment === "excluded") {
          continue;
        }
        const linkedToDecision =
          other.linkedDecisionIds.includes(decision.id) ||
          decision.linkedItemIds.includes(other.id);
        if (!linkedToDecision) continue;
        for (const a of extractNormalizedAmounts(`${other.title} ${other.description}`)) {
          amounts.add(a);
        }
      }
    }
    if (amounts.size < 2) continue;

    if (decision.status === "open") {
      return "unresolved";
    }
    if (decision.status === "resolved" && decision.answer) {
      const answerAmounts = extractNormalizedAmounts(decision.answer.text);
      if (
        answerAmounts.length > 0 &&
        !itemAmounts.some((amt) => answerAmounts.includes(amt))
      ) {
        return "superseded";
      }
    }
  }
  return "none";
}

export function isBlockedByUnresolvedBudgetConflict(
  item: Item,
  state: Pick<import("@/lib/contracts").ProjectState, "items" | "decisions">
): boolean {
  return getBudgetConflictStatus(item, state) === "unresolved";
}

/**
 * Determines provenance after a builder edit. Modifying either `title` or
 * `description` switches provenance to `"builder-edited"` so builder-written
 * text never retains `"client-quoted"` attribution.
 */
export function resolveEditedProvenance(
  before: Pick<Item, "provenance" | "title" | "description">,
  patch: { title?: string; description?: string }
): ItemProvenance {
  const titleChanged = patch.title !== undefined && patch.title !== before.title;
  const descriptionChanged =
    patch.description !== undefined && patch.description !== before.description;
  return titleChanged || descriptionChanged ? "builder-edited" : before.provenance;
}
