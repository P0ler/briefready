/**
 * Models decorate the quotes they copy. This maps a decorated quote back to a piece of the client's own text,
 * before EvidenceLock checks it. It only ever returns an exact, unbroken slice of that text, or the quote
 * as it was given, which EvidenceLock then rejects as before.
 */

const WRAPPING = /^[\s"'`“”‘’]+|[\s"'`“”‘’]+$/g;
const EDGE_DOTS = /^(?:\.{3,}|…)+|(?:\.{3,}|…)+$/g;
const DOTS = /\.{3,}|…/;
const MAX_JOINED = 300;

/** Same length as the input, so positions found here are positions in the original. */
const fold = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[\r\n\t\u00a0]/g, ' ');

function slice(source: string, folded: string, quote: string): string | null {
  if (!quote) return null;
  if (source.includes(quote)) return quote;
  const at = folded.indexOf(fold(quote));
  return at < 0 ? null : source.slice(at, at + quote.length);
}

/** "A ... B" becomes everything from A to B, so the words the model skipped are back in. One sentence only. */
function joined(source: string, folded: string, quote: string): string | null {
  const parts = quote.split(DOTS).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  let start = -1;
  let end = 0;
  for (const part of parts) {
    const wanted = fold(part);
    const at = folded.indexOf(wanted, end);
    if (at < 0 || folded.indexOf(wanted) !== folded.lastIndexOf(wanted)) return null;
    if (start < 0) start = at;
    end = at + wanted.length;
  }
  const span = source.slice(start, end);
  return span.length <= MAX_JOINED && !/[\r\n]|[.!?।]\s/.test(span) ? span : null;
}

export function exactQuote(source: string, quote: string): string {
  if (source.includes(quote)) return quote;
  const folded = fold(source);
  let bare = quote.trim();
  for (let previous = ''; previous !== bare; ) {
    const found = slice(source, folded, bare);
    if (found) return found;
    previous = bare;
    bare = bare.replace(EDGE_DOTS, '').replace(WRAPPING, '');
  }
  return joined(source, folded, bare) ?? quote;
}

/** Applies exactQuote to every `evidenceQuotes` list in a model's answer. */
export function exactQuotes<T>(draft: T, source: string): T {
  if (Array.isArray(draft)) return draft.map((v) => exactQuotes(v, source)) as T;
  if (!draft || typeof draft !== 'object') return draft;
  return Object.fromEntries(
    Object.entries(draft).map(([key, value]) => [
      key,
      key === 'evidenceQuotes' && Array.isArray(value) ? value.map((q) => exactQuote(source, q)) : exactQuotes(value, source),
    ]),
  ) as T;
}
