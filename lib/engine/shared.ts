import type { Checklist, Decision, Item, Question, Source } from '../schema';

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

export const isFirm = (category: Item['category']) => category === 'confirmed' || category === 'excluded';

/**
 * The evidence rules for one item. `item.evidence` is checked against `sources`; a hedged quote
 * holds the item at unclear unless the freelancer has already accepted it.
 */
export function enforce(item: Item, sources: Source[]): Item {
  const carriesNone = item.category === 'suggested' || item.category === 'missing';
  if (carriesNone || item.origin === 'freelancer') {
    return {
      ...item,
      category: isFirm(item.category) ? 'unclear' : item.category,
      evidence: [],
    };
  }

  const evidence = item.evidence.flatMap((e) => {
    const source = sources.find((s) => s.id === e.sourceId);
    if (!source) return [];
    const spans = findAll(source.text, e.quote);
    const span = spans.find((s) => s.start === e.start && s.end === e.end) ?? spans[0];
    return span ? [{ sourceId: source.id, quote: source.text.slice(span.start, span.end), ...span }] : [];
  });

  if (evidence.length === 0) {
    if (!isFirm(item.category) && item.evidence.length === 0) return { ...item, evidence };
    return {
      ...item,
      category: 'unclear',
      proposed: item.proposed ?? item.category,
      needsReview: true,
      evidence,
      flags: addFlag(item.flags, 'quote-not-found'),
    };
  }

  const hedged = evidence.some((e) => isHedged(sources.find((s) => s.id === e.sourceId)!.text, e.quote));
  const accepted = item.flags.includes('hedged') && !item.needsReview;
  const hold = (hedged && !accepted) || item.needsReview;
  if (!hold) return { ...item, evidence };
  return {
    ...item,
    category: isFirm(item.category) ? 'unclear' : item.category,
    proposed: item.proposed ?? item.category,
    needsReview: true,
    evidence,
    flags: hedged ? addFlag(item.flags, 'hedged') : item.flags,
  };
}

export const addFlag = (flags: string[], flag: string) => (flags.includes(flag) ? flags : [...flags, flag]);

/** A decision is settled once the client's own words confirm or exclude it without pending review. */
export const isSettled = (items: Item[], key: string) =>
  items.some((i) => i.decisionKey === key && isFirm(i.category) && i.evidence.length > 0 && !i.needsReview);

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function matchSingleOption(options: string[], haystack: string): string | undefined {
  const hits = options.filter((opt) => {
    const trimmed = opt.trim();
    if (!trimmed) return false;
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegex(trimmed)}(?![\\p{L}\\p{N}_])`, 'iu');
    return re.test(haystack);
  });
  return hits.length === 1 ? hits[0] : undefined;
}

/** Resolves a canonical option from an explicit AI answer or unambiguous wording in text/quotes. */
export function resolveOptionAnswer(
  decision: Decision,
  text: string,
  quotes: string[],
  category: Item['category'],
  explicit?: string | null,
): string | undefined {
  const direct = explicit?.trim();
  if (direct) {
    const exact = decision.options.find((opt) => opt.trim().toLowerCase() === direct.toLowerCase());
    if (exact) return exact;
  }
  const fromText = matchSingleOption(decision.options, text);
  if (fromText) return fromText;
  const fromQuote = matchSingleOption(decision.options, quotes.join(' '));
  if (fromQuote) return fromQuote;
  if (category === 'excluded' && decision.options.length === 2 && decision.options.includes('Yes') && decision.options.includes('No')) {
    return 'No';
  }
  return undefined;
}

const SPECIFIC_MUSIC = /\b(?:trendy|upbeat|lofi|lo-fi|chill|energetic|cinematic|acoustic|pop|hip[- ]?hop|rap|rock|jazz|electronic|edm|classical|instrumental|royalty[- ]?free|copyright[- ]?free|viral|trending|catchy|fast[- ]?paced|slow|dramatic|ambient|background|no)\s+(?:music|audio|track|soundtrack|bgm)\b|\b(?:music|soundtrack|bgm)\b.*\b(?:i\s+will|you\s+will|you\s+pick|you\s+choose|trendy|upbeat|lofi|lo-fi|no\s+music)\b/i;

/** Infers a checklist decisionKey only for clear, verified points where the AI omitted the key. */
export function inferDecisionKey(item: Item, checklist: Checklist, takenKeys: Set<string>): string | undefined {
  if (!isFirm(item.category) || item.evidence.length === 0 || item.needsReview || item.decisionKey) return undefined;
  const combined = `${item.text} ${item.evidence.map((e) => e.quote).join(' ')}`;
  const available = (key: string) => checklist.decisions.some((d) => d.key === key) && !takenKeys.has(key);

  if (
    available('order_method') &&
    /\b(?:orders?|ordering)\b.*\b(?:whatsapp|online\s+cart|phone\s+call)\b|\b(?:whatsapp|online\s+cart|phone\s+call)\b.*\b(?:orders?|ordering)\b|\bno\s+(?:online\s+)?ordering\b/i.test(
      combined,
    )
  ) {
    return 'order_method';
  }
  if (
    available('music') &&
    ((item.category === 'excluded' && /\b(?:music|soundtrack|bgm|background\s+audio)\b/i.test(combined)) ||
      SPECIFIC_MUSIC.test(combined))
  ) {
    return 'music';
  }
  if (
    available('branding') &&
    /\b(?:brand\s+colou?rs?|colou?r\s+palette|brand\s+fonts?|typography|brand\s+guidelines|logo\s+and\s+(?:brand\s+)?colou?rs?|colou?rs?\s+and\s+fonts?)\b/i.test(
      combined,
    )
  ) {
    return 'branding';
  }
  if (
    available('references') &&
    /\b(?:style\s+(?:reference|example)s?|references?\s+for\s+(?:the\s+)?style|examples?\s+of\s+(?:a\s+)?style|inspired\s+by)\b/i.test(
      combined,
    )
  ) {
    return 'references';
  }
  if (available('usage') && /\b(?:online\s+only|print\s+only|both\s+online\s+and\s+print)\b/i.test(combined)) {
    return 'usage';
  }
  if (available('voiceover') && /\b(?:voice[- ]?over|narration)\b/i.test(combined)) {
    return 'voiceover';
  }
  if (available('footage') && /\b(?:animation\s+only|need\s+to\s+film|send\s+(?:the\s+)?(?:clips|footage))\b/i.test(combined)) {
    return 'footage';
  }
  return undefined;
}

export function uniqueId(items: Item[], wanted: string): string {
  let id = wanted;
  for (let n = 2; items.some((i) => i.id === id); n++) id = `${wanted}-${n}`;
  return id;
}

export function missingItem(items: Item[], key: string, text: string): Item {
  return {
    id: uniqueId(items, `m-${key}`),
    category: 'missing',
    text,
    decisionKey: key,
    evidence: [],
    origin: 'checklist',
    editedByUser: false,
    needsReview: false,
    flags: [],
  };
}

export function checklistQuestion(decision: Decision, status: Question['status']): Question {
  return {
    id: `q-${decision.key}`,
    decisionKey: decision.key,
    text: decision.question,
    options: [...decision.options],
    impact: decision.impact,
    status,
    aiFound: false,
  };
}

/** Keeps a decision's question in step after its items changed. */
export function syncQuestions(questions: Question[], before: Item[], after: Item[], key: string): Question[] {
  const was = isSettled(before, key);
  const now = isSettled(after, key);
  return questions.map((q): Question => {
    if (q.decisionKey !== key) return q;
    if (now && !was && q.status === 'open') return { ...q, status: 'answered' };
    if (was && !now && q.status === 'answered') return { ...q, status: 'open' };
    return q;
  });
}
