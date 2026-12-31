import type { ChangeProposal, Decision, Item, ProjectState, ReplyDraft, ReviewFlag, Source, StateChange } from '@/lib/contracts';
import { propagateDependencies } from './propagate';
import { chooseOption, clip, commit, hedged, isValidEvidence, locate, sameEvidence, type Result } from './shared';

type DecisionChange = Extract<StateChange, { op: 'update-decision' }>;

/** Turns the model's reading of a reply into typed changes. Nothing is applied here. */
export function buildProposal(state: ProjectState, draft: ReplyDraft, source: Source): ChangeProposal {
  const changes: StateChange[] = [];
  const flags: ReviewFlag[] = [];
  const touched = new Set<string>();
  // Each question as the changes so far leave it, so two changes on one question chain.
  const working = new Map(state.decisions.map((d) => [d.id, d]));
  const flag = (itemId: string | null, reason: string) =>
    flags.push({ id: `${source.id}-f${flags.length + 1}`, itemId, reason: clip(reason), status: 'open' });

  draft.changes.forEach((c, i) => {
    const evidence = locate(source, c.quote);
    const title = clip(c.title);
    if (!evidence) return flag(null, `Set aside, no matching quote: ${title}`);
    const before = c.op === 'add' ? undefined : state.items.find((x) => x.id === c.itemId && x.lifecycle !== 'superseded');
    if (c.op !== 'add' && (!before || touched.has(before.id))) return flag(null, `Set aside, no current point to change: ${title}`);

    const isHedge = hedged(evidence, [source]);
    const commitment = isHedge ? 'tentative' : c.op === 'withdraw' ? 'excluded' : c.commitment;
    // The question the reply names, and every question resting on the replaced point.
    const linked = state.decisions.filter((d) => before && d.linkedItemIds.includes(before.id)).map((d) => d.id);
    const targets = [...new Set([...(c.decisionId && working.has(c.decisionId) ? [c.decisionId] : []), ...linked])].slice(0, 20);
    if (changes.length + 1 + targets.length > 100) return flag(null, `Set aside, too many changes at once: ${title}`);
    if (before) touched.add(before.id);

    const after: Item = {
      id: `${source.id}-i${i + 1}`,
      title: title || before?.title || clip(evidence.quote),
      description: c.description.trim().slice(0, 2000),
      provenance: 'client-quoted',
      commitment,
      specStatus: 'actionable',
      lifecycle: 'active',
      reviewStatus: 'pending',
      evidence: [evidence],
      linkedDecisionIds: targets,
    };
    changes.push(before ? { op: 'replace-item', targetId: before.id, before, after } : { op: 'add-item', item: after });
    if (isHedge) flag(after.id, 'Hedged wording: check before treating as agreed');

    // Dropping a point reopens its question; it does not answer it.
    const settles = commitment !== 'tentative' && c.op !== 'withdraw';
    for (const id of targets) {
      const decision = working.get(id)!;
      const option = settles ? chooseOption(decision, commitment, c.optionLabel, after.title, evidence.quote) : null;
      const next: Decision = {
        ...decision,
        linkedItemIds: [...decision.linkedItemIds.filter((x) => x !== before?.id), after.id].slice(-50),
        evidence: [...decision.evidence, evidence].slice(-20),
        status: decision.status === 'deactivated' ? 'deactivated' : settles ? 'resolved' : 'open',
        answer: settles ? { optionId: option?.id ?? null, text: option?.label ?? after.title, evidence: [evidence] } : null,
      };
      working.set(id, next);
      changes.push({ op: 'update-decision', targetId: id, before: decision, after: next });
    }
  });

  return { id: `proposal-${source.id}`, projectId: state.id, baseVersion: state.version, source, changes, reviewFlags: flags.slice(0, 100) };
}

/** Equality that does not depend on key order. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  );
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

export function validateProposal(state: ProjectState, proposal: ChangeProposal): Result<ChangeProposal> {
  const fail = (error: string) => ({ ok: false as const, error });
  if (proposal.projectId !== state.id) return fail('This change belongs to another project.');
  if (proposal.baseVersion !== state.version) return fail('The project changed after this reply was read. Read the reply again.');
  if (state.sources.some((s) => s.id === proposal.source.id)) return fail('This reply was already added.');
  const quoted = (e: Decision['evidence']) => e.length > 0 && e.every((x) => isValidEvidence(x, [proposal.source]));
  const ids = new Set(state.items.map((i) => i.id));
  const replaced = new Set<string>();
  const working = new Map(state.decisions.map((d) => [d.id, d]));
  for (const change of proposal.changes) {
    if (change.op === 'replace-item' || change.op === 'update-item') {
      const current = state.items.find((i) => i.id === change.targetId);
      if (!current || current.lifecycle === 'superseded' || !same(current, change.before)) return fail('A point changed since this was proposed.');
    }
    if (change.op === 'replace-item') {
      if (replaced.has(change.targetId)) return fail('One point is replaced twice.');
      replaced.add(change.targetId);
    }
    if (change.op === 'update-decision') {
      // Either the question as it is now, or as an earlier change here leaves it.
      const known = [state.decisions.find((d) => d.id === change.targetId), working.get(change.targetId)];
      if (change.after.id !== change.targetId || !known.some((d) => d && same(d, change.before))) return fail('A question changed since this was proposed.');
      const { answer } = change.after;
      if (answer && !quoted(answer.evidence)) return fail('A quote does not match the reply.');
      if (answer?.optionId && !working.get(change.targetId)!.options.some((o) => o.id === answer.optionId)) return fail('An answer is not one of the options.');
      working.set(change.targetId, change.after);
    }
    const item = change.op === 'add-item' ? change.item : change.op === 'replace-item' ? change.after : null;
    if (!item) continue;
    if (ids.has(item.id)) return fail('A point with this ID already exists.');
    ids.add(item.id);
    if (!quoted(item.evidence)) return fail('A quote does not match the reply.');
    if (item.commitment !== 'tentative' && item.evidence.some((e) => hedged(e, [proposal.source]))) return fail('Hedged wording cannot be agreed yet.');
  }
  return { ok: true, value: proposal };
}

/** The question with one approved change folded into how it stands now. */
function fold(current: Decision, change: DecisionChange, added: Set<string>, settled: Set<string>, source: Source): Decision | null {
  const { before, after } = change;
  const fresh = after.linkedItemIds.filter((id) => !before.linkedItemIds.includes(id));
  // If the point behind this answer was not approved, leave the question alone.
  if (!fresh.length || fresh.some((id) => !added.has(id))) return null;
  const removed = new Set(before.linkedItemIds.filter((id) => !after.linkedItemIds.includes(id)));
  const quote = after.evidence.at(-1);
  const evidence =
    quote && isValidEvidence(quote, [source]) && !current.evidence.some((e) => sameEvidence(e, quote))
      ? [...current.evidence, quote].slice(-20)
      : current.evidence;
  // A later "maybe" in the same reply does not undo what that reply settled.
  const answer = after.answer ?? (settled.has(current.id) ? current.answer : null);
  if (after.answer) settled.add(current.id);
  return {
    ...current,
    linkedItemIds: [...current.linkedItemIds.filter((id) => !removed.has(id) && !fresh.includes(id)), ...fresh].slice(-50),
    evidence,
    status: current.status === 'deactivated' ? 'deactivated' : answer ? 'resolved' : 'open',
    answer,
  };
}

/** All or nothing. Pass the proposal with only the approved changes in it. */
export function applyProposal(state: ProjectState, proposal: ChangeProposal, now: string): Result<ProjectState> {
  const checked = validateProposal(state, proposal);
  if (!checked.ok) return checked;

  let { items, decisions } = state;
  const applied: StateChange[] = [];
  const added = new Set(proposal.changes.flatMap((c) => (c.op === 'add-item' ? [c.item.id] : c.op === 'replace-item' ? [c.after.id] : [])));
  const replaced = new Map<string, string>();
  const settled = new Set<string>();
  for (const change of proposal.changes) {
    if (change.op === 'add-item') items = [...items, { ...change.item, reviewStatus: 'reviewed' }];
    else if (change.op === 'replace-item') {
      items = [...items.map((i): Item => (i.id === change.targetId ? { ...i, lifecycle: 'superseded' } : i)), { ...change.after, reviewStatus: 'reviewed' }];
      replaced.set(change.targetId, change.after.id);
    } else if (change.op === 'update-decision') {
      const current = decisions.find((d) => d.id === change.targetId)!;
      const next = fold(current, change, added, settled, proposal.source);
      if (!next) continue;
      decisions = decisions.map((d) => (d.id === next.id ? next : d));
      applied.push({ op: 'update-decision', targetId: next.id, before: current, after: next });
      continue;
    } else continue;
    applied.push(change);
  }
  if (!applied.length) return { ok: true, value: state };

  // No question may keep pointing at a replaced point.
  decisions = decisions.map((d) =>
    d.linkedItemIds.some((id) => replaced.has(id)) ? { ...d, linkedItemIds: [...new Set(d.linkedItemIds.map((id) => replaced.get(id) ?? id))] } : d,
  );
  const sources = [...state.sources, proposal.source];
  const reviewFlags = [...state.reviewFlags, ...proposal.reviewFlags.filter((f) => f.itemId === null || added.has(f.itemId))];
  if (sources.length > 50 || items.length > 300 || reviewFlags.length > 300 || applied.length > 100) {
    return { ok: false, error: 'This project is full. Save it and start a new one for further replies.' };
  }
  const next = commit(state, { sources, items, decisions, reviewFlags }, {
    changes: applied, summary: 'Applied a client reply', sourceId: proposal.source.id, now,
  });
  return { ok: true, value: propagateDependencies(next, state) };
}
