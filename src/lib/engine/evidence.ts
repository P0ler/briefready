import type { EngineResult, Evidence, Source, VerifiedEvidenceResult } from '@/lib/contracts';

export type Span = { start: number; end: number };

/** Unifies curly quotes and collapses whitespace runs, remembering where each character came from. */
function normalise(value: string) {
  let out = '';
  const from: number[] = [];
  const to: number[] = [];
  for (let i = 0; i < value.length; i++) {
    let c = value.charAt(i);
    if (/\s/.test(c)) {
      if (out.endsWith(' ')) {
        to[to.length - 1] = i + 1;
        continue;
      }
      c = ' ';
    } else if (/[\u2018\u2019\u201A\u201B]/.test(c)) c = "'";
    else if (/[\u201C\u201D\u201E\u201F]/.test(c)) c = '"';
    out += c;
    from.push(i);
    to.push(i + 1);
  }
  return { out, from, to };
}

export function findAll(text: string, quote: string): Span[] {
  const needle = normalise(quote).out.trim();
  if (!needle) return [];
  const hay = normalise(text);
  const spans: Span[] = [];
  for (let at = hay.out.indexOf(needle); at !== -1; at = hay.out.indexOf(needle, at + 1)) {
    spans.push({ start: hay.from[at]!, end: hay.to[at + needle.length - 1]! });
  }
  return spans;
}

export function findQuote(text: string, quote: string): Span | null {
  return findAll(text, quote)[0] ?? null;
}

const HEDGE = /(?<![\p{L}\p{N}_])(?:might|maybe|later|optional|if|not\s+sure|shayad|baad\s+mein)(?![\p{L}\p{N}_])/iu;

/** A sentence ends at . ! ? or a line break. A line ending in "," or ":" carries on. */
function isBoundary(text: string, i: number): boolean {
  const c = text.charAt(i);
  if (c === '\n') return !/[,:]\s*$/.test(text.slice(Math.max(0, i - 20), i));
  if (!/[.!?\u2026]/.test(c)) return false;
  if (/(?:e\.g|i\.e)$/i.test(text.slice(Math.max(0, i - 3), i))) return false;
  return i + 1 >= text.length || /\s/.test(text.charAt(i + 1));
}

function sentenceAround(text: string, { start, end }: Span): string {
  let from = start;
  while (from > 0 && !isBoundary(text, from - 1)) from--;
  let to = end;
  if (!isBoundary(text, end - 1)) while (to < text.length && !isBoundary(text, to)) to++;
  return text.slice(from, to);
}

/** Looks at every place the quote occurs, so a repeated phrase cannot hide a hedge. */
export function isHedged(text: string, quote: string): boolean {
  return findAll(text, quote).some((span) => HEDGE.test(sentenceAround(text, span)));
}


export function verifyEvidence(source: Source, quotes: readonly string[]): EngineResult<VerifiedEvidenceResult> {
  const verified: Evidence[] = [];
  const unmatchedQuotes: string[] = [];
  for (const quote of quotes) {
    const span = findQuote(source.text, quote);
    if (span) verified.push({ sourceId: source.id, quote: source.text.slice(span.start, span.end), ...span });
    else unmatchedQuotes.push(quote);
  }
  return { ok: true, value: { verified, unmatchedQuotes }, warnings: [] };
}
