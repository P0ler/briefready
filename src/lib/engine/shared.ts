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
      /\b(?:maybe|might|perhaps|possibly|not\s+sure|unsure|haven't\s+decided|havent\s+decided|undecided|tbd|to\s+be\s+confirmed|probably|hopefully|shayad|dekhte\s+hain|pakka\s+nahi|confirm\s+nahi|soch\s+rahe)\b/i,
  },
  {
    kind: "conditional",
    pattern:
      /\b(?:if|unless|depending\s+on|only\s+when|assuming|provided\s+that|in\s+case|whether)\b|\bagar\b(?=[^.!?\n]{1,60}\b(?:toh|to|ho|hoga|hogi|hua|rahi|raha|rahe|mile|chahte|chahiye|zaroorat|sales|budget|revenue|team|client|possible)\b)/i,
  },
  {
    kind: "negation",
    pattern:
      /\b(?:no|not|never|don't|do\s+not|without|exclude|excluding|skip|none|nahi)\b|\bmat\s+(?:karo|karna|add|lagao|daalo|daalna|rakhna|banao|use|include)\b|\bbina\s+(?:[a-z]+\s+){0,2}(?:payment|login|app|gallery|signup|booking|checkout|extra|kisi|delay|charge|cost)\b/i,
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
  // phones and word processors type ’ where the patterns expect '
  const plain = text.replace(/[\u2018\u2019]/g, "'");
  for (const { kind, pattern } of CONTEXTUAL_SIGNAL_PATTERNS) {
    const match = pattern.exec(plain);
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

const DEFERRAL_QUALIFIER_PATTERN =
  /\b(?:not\s+now|not\s+yet|hold\s+off|pause\s+for\s+now|wait\s+until|for\s+now|later|next\s+(?:quarter|month|year)|after\s+launch|in\s+phase\s*(?:2|two)|phase\s*(?:2|two)|once\s+we|down\s+the\s+road|someday|eventually|abhi\s+nahi|baad\s+mein|agle\s+(?:mahine|saal|quarter)|abhi\s+ke\s+liye|dekhte\s+hain)\b/i;

export interface PendingChangeAuthResult {
  authorized: boolean;
  errorCode?: "EVIDENCE_NOT_FOUND" | "INVALID_TRANSITION";
  reason?: string;
}

/**
 * Shared deferred-change authorization check used identically by
 * `buildProposalFromReply` and direct `resolveDecision`.
 *
 * Rejects:
 * - Reuse of the original tentative proposal evidence.
 * - Unrelated historical evidence from sources strictly earlier than the
 *   pending change's proposal source.
 * - Surrounding client context containing uncertainty, conditional,
 *   retraction, negation, or temporal-deferral qualifiers.
 *
 * Does NOT block concrete future delivery dates (e.g., "by March 15",
 * "within 2 weeks").
 */
export function checkPendingChangeAuthorization(input: {
  pendingChange: NonNullable<import("@/lib/contracts").Decision["pendingChange"]>;
  answerText: string;
  evidence: readonly Evidence[];
  sourceMap: ReadonlyMap<string, Source>;
  projectSources: readonly Source[];
}): PendingChangeAuthResult {
  const { pendingChange, answerText, evidence, sourceMap, projectSources } = input;

  const isSameAsProposal = (ev: Evidence) =>
    pendingChange.proposalEvidence.some(
      (p) =>
        p.sourceId === ev.sourceId &&
        p.start === ev.start &&
        p.end === ev.end &&
        p.quote === ev.quote
    );

  const distinctEvidence = evidence.filter((ev) => !isSameAsProposal(ev));
  if (distinctEvidence.length === 0) {
    return {
      authorized: false,
      errorCode: "EVIDENCE_NOT_FOUND",
      reason: `Original uncertain proposal evidence for "${pendingChange.id}" cannot authorize its own confirmation.`,
    };
  }

  // Reject unrelated historical evidence from sources created strictly before
  // the tentative proposal source.
  const proposalSourceIds = new Set(
    pendingChange.proposalEvidence.map((p) => p.sourceId)
  );
  let proposalSourceIdx = -1;
  for (let i = 0; i < projectSources.length; i++) {
    if (proposalSourceIds.has(projectSources[i]!.id)) {
      proposalSourceIdx = Math.max(proposalSourceIdx, i);
    }
  }
  if (proposalSourceIdx >= 0) {
    for (const ev of distinctEvidence) {
      const idx = projectSources.findIndex((s) => s.id === ev.sourceId);
      if (idx >= 0 && idx < proposalSourceIdx) {
        return {
          authorized: false,
          reason: `Historical evidence from an earlier message cannot authorize deferred change "${pendingChange.id}".`,
        };
      }
    }
  }

  const contextsToCheck: string[] = [answerText];
  for (const ev of distinctEvidence) {
    const src = sourceMap.get(ev.sourceId);
    if (!src) continue;
    contextsToCheck.push(sentenceContextAround(src.text, ev.start, ev.end));
  }

  for (const ctx of contextsToCheck) {
    if (DEFERRAL_QUALIFIER_PATTERN.test(ctx)) {
      return {
        authorized: false,
        reason: `Deferred change "${pendingChange.id}" stays open: acceptance is qualified or deferred to a later time.`,
      };
    }
    const signals = detectContextualSignals(ctx);
    const blocking = signals.find(
      (s) =>
        s.kind === "uncertainty" ||
        s.kind === "conditional" ||
        s.kind === "retraction" ||
        s.kind === "negation"
    );
    if (blocking) {
      return {
        authorized: false,
        reason: `Deferred change "${pendingChange.id}" stays open: acceptance contains ${blocking.kind} wording ("${blocking.match}").`,
      };
    }
  }

  return { authorized: true };
}

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "to", "of", "in", "on", "at", "by",
  "for", "with", "is", "are", "was", "were", "be", "been", "it", "this", "that",
  "these", "those", "we", "i", "you", "they", "our", "your", "my", "as", "so",
  "if", "not", "no", "yes", "ok", "need", "want", "please", "also", "just",
]);

/**
 * Conservative evidence-adequacy check for **item/requirement claims**.
 * Intentionally NOT applied to direct short decision replies (e.g., "Yes", "No", "2").
 *
 * Rejects punctuation-only, whitespace-only, single-character, stopword-only,
 * and unrelated short mid-word substring matches (e.g. "a" inside "bakery"),
 * while allowing meaningful short technical terms (e.g. "UI", "4K", "SEO", "API").
 *
 * NOTE: Lexical adequacy does NOT establish semantic entailment.
 */
export function isAdequateItemEvidence(
  ev: Evidence,
  source: Source
): boolean {
  if (!hasExactEvidenceSpan(source, ev)) return false;
  const trimmed = ev.quote.trim();
  if (trimmed.length < 2) return false;
  if (!/[\p{L}\p{N}]/u.test(trimmed)) return false;

  const words = trimmed.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length === 0) return false;
  if (words.every((w) => STOPWORDS.has(w))) return false;

  // Reject short fragments buried mid-word inside an unrelated token.
  if (trimmed.length <= 3) {
    const prev = ev.start > 0 ? source.text.charAt(ev.start - 1) : "";
    const next = ev.end < source.text.length ? source.text.charAt(ev.end) : "";
    if (/[\p{L}\p{N}]/u.test(prev) || /[\p{L}\p{N}]/u.test(next)) {
      return false;
    }
  }

  return true;
}

const SCOPE_GATING_LEADING_CLAUSE =
  /^\s*(?:depending\s+on|assuming|provided\s+that|subject\s+to)\b/i;
const SCOPE_GATING_BUSINESS_CONDITION =
  /\b(?:if|unless|only\s+if|depending\s+on|assuming|provided\s+that|in\s+case)\b[^.!?\n]{0,80}\b(?:sales|revenue|funding|budget|team\s+expands?|we\s+grow|go(?:es)?\s+well|picks?\s+up|works?\s+out|phase\s*(?:2|two)|next\s+(?:quarter|month|year)|after\s+launch|traffic\s+grows?|approv(?:ed|al)|if\s+needed|if\s+required|if\s+time\s+allows?|if\s+possible|later)\b|\bagar\b[^.!?\n]{0,80}\b(?:sales|revenue|funding|budget|team|achhi|achha|bada|badi|hoga|hogi|hua|toh|baad\s+mein|zaroorat)\b/i;
const BEHAVIORAL_UX_CONDITION =
  /\b(?:if|when)\s+(?:a\s+|the\s+)?(?:login|password|form|payment|request|upload|search|user|order|session|photo|image|link|api|server|email)\b[^.!?\n]{0,50}\b(?:fails?|wrong|invalid|empty|missing|times?\s+out|errors?|submitted?|placed|succeeds?|expires?)\b/i;

/**
 * Distinguishes **scope-gating conditions** (conditions governing *whether* a
 * requirement is authorized to be built) from **behavioral/UX conditions**
 * (conditions describing *how* confirmed functionality should behave).
 */
export function isScopeGatingConditionalSentence(text: string): boolean {
  if (SCOPE_GATING_LEADING_CLAUSE.test(text)) return true;
  if (SCOPE_GATING_BUSINESS_CONDITION.test(text)) return true;
  if (BEHAVIORAL_UX_CONDITION.test(text)) return false;
  return false;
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
