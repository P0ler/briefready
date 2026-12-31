import type { Decision, DecisionAnswer, EngineErrorCode, EngineResult, Evidence, Item, Source, StateChange } from '@/lib/contracts';
import { findQuote, isHedged } from './evidence';

export const ok = <T>(value: T, warnings: string[] = []): EngineResult<T> => ({ ok: true, value, warnings });
export const fail = (code: EngineErrorCode, message: string): { ok: false; error: { code: EngineErrorCode; message: string } } => ({ ok: false, error: { code, message } });

export const clip = (value: string, max = 500) => value.trim().replace(/\s+/g, ' ').slice(0, max);
export const slug = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 150) || 'option';
export const unique = <T>(list: T[]) => [...new Set(list)];

/** Hands out IDs that are not in `taken` yet. */
export const idMaker = (taken: Iterable<string>) => {
  const used = new Set(taken);
  return (base: string) => {
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}_${n}`;
    used.add(id);
    return id;
  };
};

/** Evidence for every quote the source really contains. */
export const locateAll = (source: Source, quotes: readonly string[]): Evidence[] =>
  mergeEvidence([], quotes.flatMap((quote) => {
    const span = findQuote(source.text, quote);
    return span ? [{ sourceId: source.id, quote: source.text.slice(span.start, span.end), ...span }] : [];
  }));

export const isValidEvidence = (e: Evidence, sources: Source[]) => {
  const text = sources.find((s) => s.id === e.sourceId)?.text;
  return text !== undefined && e.end <= text.length && text.slice(e.start, e.end) === e.quote;
};

export const sameEvidence = (a: Evidence, b: Evidence) => a.sourceId === b.sourceId && a.start === b.start && a.end === b.end;
export const mergeEvidence = (a: Evidence[], b: Evidence[]) => b.reduce((all, e) => (all.some((x) => sameEvidence(x, e)) ? all : [...all, e]), a);

export const hedged = (evidence: Evidence[], sources: Source[]) =>
  evidence.some((e) => {
    const source = sources.find((s) => s.id === e.sourceId);
    return !!source && isHedged(source.text, e.quote);
  });

/** The single option named in the first text that names exactly one. */
export function matchOption(options: Decision['options'], texts: string[]): Decision['options'][number] | null {
  for (const text of texts) {
    const hits = options.filter((o) => {
      const escaped = o.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu').test(text);
    });
    if (hits.length === 1) return hits[0]!;
  }
  return null;
}

/** What a firm point says about a question. Something ruled out can only choose a "No ..." option. */
export function answerFrom(decision: Decision, item: Item): DecisionAnswer {
  const quotes = item.evidence.map((e) => e.quote);
  // The builder's own wording must not choose an option on the client's behalf.
  const own = item.provenance === 'builder-edited';
  const excluded = item.commitment === 'excluded';
  const option = matchOption(excluded ? decision.options.filter((o) => /^no\b/i.test(o.label)) : decision.options, own ? quotes : [item.title, ...quotes]);
  const wording = own && quotes[0] ? clip(quotes[0]) : item.title;
  return { optionId: option?.id ?? null, text: option?.label ?? (excluded ? `Not included: ${wording}` : wording), evidence: item.evidence };
}

/** A question for a tentative point that has none. */
export const confirmQuestion = (id: string, item: Item): Decision => ({
  id, title: item.title, question: `Can you confirm: ${item.title.replace(/[.?!]+$/, '')}?`, linkedItemIds: [item.id],
  evidence: item.evidence, origin: 'ambiguity', impact: 'effort-shaping', status: 'open', options: [], answer: null,
});

/** Makes item and decision links agree, and drops links to records that are gone. */
export function syncLinks(items: Item[], decisions: Decision[]): { items: Item[]; decisions: Decision[] } {
  const live = items.filter((i) => i.lifecycle !== 'superseded');
  const linked = decisions.map((d): Decision => ({
    ...d,
    linkedItemIds: unique([...d.linkedItemIds.filter((id) => live.some((i) => i.id === id)), ...live.filter((i) => i.linkedDecisionIds.includes(d.id)).map((i) => i.id)]),
  }));
  return {
    decisions: linked,
    items: items.map((i) => ({
      ...i,
      linkedDecisionIds: unique([...i.linkedDecisionIds.filter((id) => linked.some((d) => d.id === id)), ...linked.filter((d) => d.linkedItemIds.includes(i.id)).map((d) => d.id)]),
    })),
  };
}

/** Reopens the questions whose answer rests on this point's quotes and on no other point. `unlink` also removes its links. */
export function release(decisions: Decision[], item: Item, items: Item[], unlink: boolean): Decision[] {
  return decisions.map((d) => {
    if (!d.linkedItemIds.includes(item.id)) return d;
    const others = items.filter((i) => i.id !== item.id && i.lifecycle !== 'superseded' && d.linkedItemIds.includes(i.id));
    const stays = (e: Evidence) => !item.evidence.some((x) => sameEvidence(x, e)) || others.some((i) => i.evidence.some((x) => sameEvidence(x, e)));
    const reopens = !!d.answer && !d.answer.evidence.every(stays);
    return {
      ...d,
      ...(unlink ? { linkedItemIds: d.linkedItemIds.filter((id) => id !== item.id), evidence: d.evidence.filter(stays) } : {}),
      ...(reopens ? { answer: null, status: d.status === 'deactivated' ? d.status : ('open' as const) } : {}),
    };
  });
}

/** History entries for questions answered or reopened between two lists. */
export function decisionChanges(before: Decision[], after: Decision[]): StateChange[] {
  return after.flatMap((d): StateChange[] => {
    const old = before.find((x) => x.id === d.id);
    if (!old || JSON.stringify(old.answer) === JSON.stringify(d.answer)) return [];
    const base = { decisionId: d.id, previousStatus: old.status, previousAnswer: old.answer };
    return [d.answer ? { type: 'resolve_decision', ...base, nextStatus: 'resolved', nextAnswer: d.answer } : { type: 'reopen_decision', ...base, nextStatus: 'open' }];
  });
}
