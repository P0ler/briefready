import {
  SourceSchema,
  type EngineResult,
  type Evidence,
  type Source,
  type VerifiedEvidenceResult,
} from "@/lib/contracts";
import {
  detectContextualSignals,
  fail,
  ok,
  sentenceContextAround,
} from "./shared";

export interface ExactSpan {
  start: number;
  end: number;
}

/**
 * Finds all exact, case-sensitive UTF-16 occurrences of `quote` in `text`.
 * Advances by 1 code unit after each match so overlapping repeats are detected.
 */
export function findAllExactOccurrences(
  text: string,
  quote: string
): ExactSpan[] {
  if (quote.length === 0) return [];
  const spans: ExactSpan[] = [];
  let cursor = 0;
  while (cursor <= text.length - quote.length) {
    const index = text.indexOf(quote, cursor);
    if (index === -1) break;
    spans.push({ start: index, end: index + quote.length });
    cursor = index + 1;
  }
  return spans;
}

function contextualSignature(
  text: string,
  span: ExactSpan
): { key: string; kinds: string[] } {
  const context = sentenceContextAround(text, span.start, span.end);
  const kinds = [...new Set(detectContextualSignals(context).map((s) => s.kind))].sort();
  return { key: kinds.join("|"), kinds };
}

/**
 * Verifies verbatim evidence quotations against the original source text
 * using JavaScript UTF-16 code unit indices (inclusive start, exclusive end).
 *
 * - Empty, whitespace-only, unmatched, or fabricated quotes go into `unmatchedQuotes`.
 * - Repeated exact quotations are distinguished from missing quotes: all exact
 *   matching occurrences are retained in `verified` and an ambiguity warning is
 *   emitted noting whether their surrounding contexts are equivalent or conflicting.
 */
export function verifyEvidence(
  source: Source,
  quotes: readonly string[]
): EngineResult<VerifiedEvidenceResult> {
  const parsedSource = SourceSchema.safeParse(source);
  if (!parsedSource.success) {
    return fail("INVALID_SCHEMA", "Invalid source record for evidence verification.", {
      issues: parsedSource.error.issues,
    });
  }

  const original = parsedSource.data;
  const verified: Evidence[] = [];
  const unmatchedQuotes: string[] = [];
  const warnings: string[] = [];

  for (const quote of quotes) {
    if (quote.length === 0 || quote.trim().length === 0) {
      unmatchedQuotes.push(quote);
      warnings.push("Rejected empty or whitespace-only evidence quotation.");
      continue;
    }

    const matches = findAllExactOccurrences(original.text, quote);

    if (matches.length === 0) {
      unmatchedQuotes.push(quote);
      warnings.push(
        `Evidence quotation not found verbatim in source "${original.id}": "${quote}".`
      );
      continue;
    }

    if (matches.length > 1) {
      const signatures = matches.map((span) =>
        contextualSignature(original.text, span)
      );
      const uniqueKeys = new Set(signatures.map((s) => s.key));
      const allKinds = [...new Set(signatures.flatMap((s) => s.kinds))];

      for (const span of matches) {
        if (original.text.slice(span.start, span.end) === quote) {
          verified.push({
            sourceId: original.id,
            quote,
            start: span.start,
            end: span.end,
          });
        }
      }

      if (uniqueKeys.size > 1) {
        warnings.push(
          `Ambiguous repeated quotation (${matches.length} occurrences) with conflicting contextual signals (${allKinds.join(", ")}) in source "${original.id}": "${quote}". Retained all exact matches for review.`
        );
      } else {
        warnings.push(
          `Ambiguous repeated quotation (${matches.length} occurrences) with equivalent context in source "${original.id}": "${quote}". Retained all exact matches for review.`
        );
      }
      continue;
    }

    const span = matches[0]!;
    if (original.text.slice(span.start, span.end) !== quote) {
      unmatchedQuotes.push(quote);
      warnings.push(`Evidence span verification failed for quotation: "${quote}".`);
      continue;
    }

    verified.push({
      sourceId: original.id,
      quote,
      start: span.start,
      end: span.end,
    });
  }

  return ok({ verified, unmatchedQuotes }, warnings);
}
