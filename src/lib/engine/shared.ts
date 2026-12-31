import type { Decision, Evidence, Item, ProjectState, Source, StateChange } from '@/lib/contracts';
import { findAll, findQuote, isHedged } from './evidence';

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const clip = (value: string, max = 500) => value.trim().replace(/\s+/g, ' ').slice(0, max);
export const slug = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 150) || 'option';

/** Builds evidence from a quote, or null when the source does not contain it. */
export function locate(source: Source, quote: string | null): Evidence | null {
  if (!quote?.trim()) return null;
  const span = findQuote(source.text, quote);
  return span ? { sourceId: source.id, quote: source.text.slice(span.start, span.end), ...span } : null;
}

export const isValidEvidence = (e: Evidence, sources: Source[]) => {
  const text = sources.find((s) => s.id === e.sourceId)?.text;
  return text !== undefined && e.end <= text.length && text.slice(e.start, e.end) === e.quote;
};

export const sameEvidence = (a: Evidence, b: Evidence) => a.sourceId === b.sourceId && a.start === b.start && a.end === b.end;

export const hedged = (e: Evidence, sources: Source[]) => {
  const source = sources.find((s) => s.id === e.sourceId);
  return !!source && findAll(source.text, e.quote).length > 0 && isHedged(source.text, e.quote);
};

/** The single option named in the text, if exactly one is. */
export function matchOption(decision: Decision, explicit: string | null, ...texts: string[]): Decision['options'][number] | null {
  return pickOption(decision.options, explicit, texts);
}

/** Something the client ruled out can only choose a "No ..." option, never the thing it names. */
export function chooseOption(decision: Decision, commitment: Item['commitment'], explicit: string | null, ...texts: string[]) {
  const options = commitment === 'excluded' ? decision.options.filter((o) => /^no\b/i.test(o.label)) : decision.options;
  return pickOption(options, explicit, texts);
}

function pickOption(options: Decision['options'], explicit: string | null, texts: string[]): Decision['options'][number] | null {
  const direct = options.find((o) => o.label.toLowerCase() === explicit?.trim().toLowerCase());
  if (direct) return direct;
  for (const haystack of texts) {
    const hits = options.filter((o) => {
      const escaped = o.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu').test(haystack);
    });
    if (hits.length === 1) return hits[0]!;
  }
  return null;
}

/** One successful transaction: one revision, one version step. */
export function commit(
  state: ProjectState,
  next: Partial<ProjectState>,
  change: { changes: StateChange[]; summary: string; sourceId: string | null; now: string },
): ProjectState {
  const version = state.version + 1;
  return {
    ...state,
    ...next,
    version,
    updatedAt: change.now,
    revisions: [...state.revisions, { id: `rev-${version}`, sourceId: change.sourceId, createdAt: change.now, summary: change.summary, changes: change.changes }].slice(-500),
  };
}

/** An item is under-specified while an active decision linked to it is open. */
export function refreshSpecStatus(items: Item[], decisions: Decision[]): Item[] {
  return items.map((item) => {
    const open = decisions.some((d) => d.status === 'open' && d.linkedItemIds.includes(item.id));
    const specStatus = open ? 'under-specified' : 'actionable';
    return item.specStatus === specStatus ? item : { ...item, specStatus };
  });
}
