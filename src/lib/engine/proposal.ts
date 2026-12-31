import {
  ChangeProposalSchema, ReplyDraftSchema,
  type ApplyProposalInput, type BuildProposalFromReplyInput, type ChangeProposal, type Decision, type DecisionAnswer, type EngineResult,
  type Evidence, type Item, type ProjectState, type ReviewFlag, type StateChange, type ValidateProposalInput,
} from '@/lib/contracts';
import { decisionFrom, HEDGE_REASON } from './create';
import { commit } from './propagate';
import { answerFrom, clip, confirmQuestion, decisionChanges, fail, hedged, idMaker, isValidEvidence, locateAll, matchOption, mergeEvidence, ok, release, syncLinks, unique } from './shared';

/** Turns the model's reading of a reply into typed changes. Nothing is applied here. */
export function buildProposalFromReply({ project, source, replyDraft, proposalId }: BuildProposalFromReplyInput): EngineResult<ChangeProposal> {
  const parsed = ReplyDraftSchema.safeParse(replyDraft);
  if (!parsed.success) return fail('INVALID_SCHEMA', 'The reading of the reply has the wrong shape.');
  if (project.sources.some((s) => s.id === source.id)) return fail('DUPLICATE_ID', 'This reply was already added.');
  const draft = parsed.data;
  const reviewFlags: ReviewFlag[] = [];
  const flagId = idMaker(project.reviewFlags.map((f) => f.id));
  const flag = (itemId: string | null, reason: string) => reviewFlags.push({ id: flagId('flag_reply'), itemId, reason, status: 'open' });
  const newId = idMaker([...project.items, ...project.decisions, ...project.recommendations].map((x) => x.id));

  const known = new Set(project.decisions.map((d) => d.id));
  const asked = draft.newDecisions.filter((d, i) => !known.has(d.tempId) && clip(d.question) && draft.newDecisions.findIndex((x) => x.tempId === d.tempId) === i);
  const newDecisionIds = new Map(asked.map((d) => [d.tempId, newId(d.tempId)]));
  const newItemIds = new Map<string, string>();
  const added: Item[] = [];
  const changes: StateChange[] = [];

  /** Shared by new points and replacements. Null when no quote matches. */
  const addItem = (id: string, quotes: string[], fields: Pick<Item, 'title' | 'description' | 'commitment' | 'specStatus' | 'provenance' | 'linkedDecisionIds'>) => {
    const evidence = locateAll(source, quotes);
    const title = clip(fields.title) || clip(evidence[0]?.quote ?? '');
    if (!evidence.length) {
      flag(null, `Set aside, no matching quote: ${title || 'untitled point'}`);
      return null;
    }
    const hedge = hedged(evidence, [source]);
    const item: Item = {
      ...fields, id: newId(id), title, description: fields.description.trim().slice(0, 2000), evidence,
      commitment: hedge ? 'tentative' : fields.commitment, lifecycle: 'active', reviewStatus: 'pending',
    };
    if (hedge) flag(item.id, HEDGE_REASON);
    added.push(item);
    changes.push({ type: 'add_item', item });
    return item;
  };

  // What the reply says about each existing question. Null means it must stay open.
  const answers = new Map<string, DecisionAnswer | null>();
  const answer = (decision: Decision, next: DecisionAnswer) => {
    const current = answers.get(decision.id);
    if (current === null) return;
    if (current?.optionId && next.optionId && current.optionId !== next.optionId) {
      answers.set(decision.id, null);
      flag(null, `Two different answers in this reply: ${decision.title}`);
    } else if (!current || (!current.optionId && next.optionId)) answers.set(decision.id, next);
  };
  for (const r of draft.decisionResolutions) {
    const decision = project.decisions.find((d) => d.id === r.targetDecisionId);
    const evidence = locateAll(source, r.evidenceQuotes);
    if (!decision) flag(null, 'Set aside, an answer to a question that does not exist');
    else if (!evidence.length) flag(null, `Set aside, no matching quote: ${decision.title}`);
    else if (hedged(evidence, [source])) {
      answers.set(decision.id, null);
      flag(null, `Hedged wording, question stays open: ${decision.title}`);
    } else {
      const quotes = evidence.map((e) => e.quote);
      const option = decision.options.find((o) => o.id === r.selectedOptionId) ?? matchOption(decision.options, quotes);
      answer(decision, { optionId: option?.id ?? null, text: clip(r.customAnswerText ?? '') || option?.label || clip(quotes[0]!), evidence });
    }
  }
  const explicit = new Set(answers.keys());
  const settleFrom = (item: Item, replacement: boolean) => {
    if (item.commitment === 'tentative') return;
    for (const decision of project.decisions) {
      if (explicit.has(decision.id) || !item.linkedDecisionIds.includes(decision.id)) continue;
      const next = answerFrom(decision, item);
      // Dropping a point reopens its question; it does not answer it.
      if (!replacement || item.commitment === 'confirmed' || next.optionId) answer(decision, next);
    }
  };

  for (const c of draft.newItems) {
    const linkedDecisionIds = unique([
      ...c.linkedDecisionTempIds.flatMap((id) => newDecisionIds.get(id) ?? (known.has(id) ? id : [])),
      ...asked.filter((d) => d.linkedItemTempIds.includes(c.tempId)).map((d) => newDecisionIds.get(d.tempId)!),
    ]);
    const item = addItem(c.tempId, c.evidenceQuotes, { title: c.title, description: c.description, commitment: c.commitment, specStatus: c.specStatus, provenance: 'client-quoted', linkedDecisionIds });
    if (!item) continue;
    if (!newItemIds.has(c.tempId)) newItemIds.set(c.tempId, item.id);
    settleFrom(item, false);
  }

  const touched = new Set<string>();
  for (const c of draft.itemUpdates) {
    const target = project.items.find((i) => i.id === c.targetItemId && i.lifecycle !== 'superseded');
    if (!target || touched.has(target.id)) {
      flag(null, `Set aside, no current point to change: ${clip(c.title ?? '') || target?.title || 'untitled point'}`);
      continue;
    }
    const dropped = c.supersede && c.title === undefined && c.description === undefined && c.commitment === undefined;
    const item = addItem(target.id, c.evidenceQuotes, {
      title: c.title ?? target.title,
      description: c.description ?? target.description,
      commitment: dropped ? 'excluded' : (c.commitment ?? target.commitment),
      specStatus: c.specStatus ?? target.specStatus,
      provenance: c.title === undefined ? target.provenance : 'client-quoted',
      linkedDecisionIds: target.linkedDecisionIds,
    });
    if (!item) continue;
    touched.add(target.id);
    newItemIds.set(target.id, item.id);
    changes.push({ type: 'supersede_item', itemId: target.id, supersededByItemId: item.id, previousLifecycle: target.lifecycle, nextLifecycle: 'superseded' });
    settleFrom(item, true);
  }

  for (const [decisionId, nextAnswer] of answers) {
    const { status, answer: previousAnswer } = project.decisions.find((d) => d.id === decisionId)!;
    if (nextAnswer) changes.push({ type: 'resolve_decision', decisionId, previousStatus: status, previousAnswer, nextStatus: 'resolved', nextAnswer });
  }
  const live = new Set(project.items.filter((i) => i.lifecycle !== 'superseded').map((i) => i.id));
  for (const c of asked) {
    const links = unique(c.linkedItemTempIds.flatMap((id) => newItemIds.get(id) ?? (live.has(id) ? id : [])));
    changes.push({ type: 'add_decision', decision: decisionFrom(c, newDecisionIds.get(c.tempId)!, links, source) });
  }
  for (const item of added) {
    const covered = item.linkedDecisionIds.length || changes.some((c) => c.type === 'add_decision' && c.decision.linkedItemIds.includes(item.id));
    if (item.commitment === 'tentative' && !covered) changes.push({ type: 'add_decision', decision: confirmQuestion(newId(`confirm_${item.id}`), item) });
  }
  for (const r of draft.newRecommendations) {
    if (project.recommendations.some((x) => x.title.toLowerCase() === r.title.toLowerCase())) continue;
    changes.push({ type: 'add_recommendation', recommendation: { ...r, id: newId('rec_reply'), status: 'pending' } });
  }
  return ok({ id: proposalId, projectId: project.id, baseVersion: project.version, source, changes, reviewFlags }, reviewFlags.map((f) => f.reason));
}

/** Equality that does not depend on key order. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  );

export function validateProposal({ project, proposal: input }: ValidateProposalInput): EngineResult<ChangeProposal> {
  const parsed = ChangeProposalSchema.safeParse(input);
  if (!parsed.success) return fail('INVALID_SCHEMA', 'This change has the wrong shape.');
  const proposal = parsed.data;
  if (proposal.projectId !== project.id) return fail('PROJECT_MISMATCH', 'This change belongs to another project.');
  if (proposal.baseVersion !== project.version) return fail('STALE_VERSION', 'The project changed after this reply was read. Read the reply again.');
  if (project.sources.some((s) => s.id === proposal.source.id)) return fail('DUPLICATE_ID', 'This reply was already added.');

  const genuine = (evidence: Evidence[]) => evidence.every((e) => isValidEvidence(e, [proposal.source]));
  const quoted = (evidence: Evidence[]) => evidence.length > 0 && genuine(evidence);
  const unquoted = fail('EVIDENCE_NOT_FOUND', 'A quote does not match the reply.');
  const unsure = fail('INVALID_TRANSITION', 'Hedged wording cannot be agreed yet.');
  const taken = fail('DUPLICATE_ID', 'A record with this ID already exists.');
  const ids = new Set([...project.items, ...project.decisions, ...project.recommendations].map((x) => x.id));
  const claim = (id: string) => !ids.has(id) && !!ids.add(id);
  const touched = new Set<string>();
  const flagIds = [...project.reviewFlags, ...proposal.reviewFlags].map((f) => f.id);
  if (new Set(flagIds).size !== flagIds.length) return taken;

  for (const change of proposal.changes) {
    switch (change.type) {
      case 'add_item': {
        const { item } = change;
        if (!claim(item.id)) return taken;
        if (!quoted(item.evidence)) return unquoted;
        if (item.commitment !== 'tentative' && hedged(item.evidence, [proposal.source])) return unsure;
        if (item.lifecycle !== 'active') return fail('INVALID_TRANSITION', 'A new point must be active.');
        break;
      }
      case 'supersede_item': {
        const current = project.items.find((i) => i.id === change.itemId);
        if (!current) return fail('INVALID_REFERENCE', 'A point to replace does not exist.');
        if (current.lifecycle === 'superseded' || current.lifecycle !== change.previousLifecycle || touched.has(current.id)) return fail('INVALID_TRANSITION', 'A point changed since this was proposed.');
        if (!change.supersededByItemId) return unquoted;
        touched.add(current.id);
        break;
      }
      case 'resolve_decision': {
        const current = project.decisions.find((d) => d.id === change.decisionId);
        if (!current) return fail('INVALID_REFERENCE', 'A question to answer does not exist.');
        if (touched.has(current.id) || current.status !== change.previousStatus || canonical(current.answer) !== canonical(change.previousAnswer)) return fail('INVALID_TRANSITION', 'A question changed since this was proposed.');
        const { optionId, evidence } = change.nextAnswer;
        if (!quoted(evidence)) return unquoted;
        if (hedged(evidence, [proposal.source])) return unsure;
        if (optionId && !current.options.some((o) => o.id === optionId)) return fail('INVALID_REFERENCE', 'An answer is not one of the options.');
        touched.add(current.id);
        break;
      }
      case 'add_decision': {
        const { decision } = change;
        if (!claim(decision.id)) return taken;
        if (!genuine(decision.evidence)) return unquoted;
        if (decision.status !== 'open' || decision.answer) return fail('INVALID_TRANSITION', 'A new question must be open.');
        break;
      }
      case 'add_recommendation':
        if (!claim(change.recommendation.id)) return taken;
        if (change.recommendation.status !== 'pending') return fail('INVALID_TRANSITION', 'A new suggestion must be pending.');
        break;
      default:
        return fail('INVALID_TRANSITION', 'A client reply cannot make this kind of change.');
    }
  }
  return ok(proposal);
}

/** All or nothing. Pass the proposal with only the approved changes in it. */
export function applyProposal({ project, proposal: input, now, revisionId }: ApplyProposalInput): EngineResult<ProjectState> {
  const checked = validateProposal({ project, proposal: input });
  if (!checked.ok) return checked;
  const proposal = checked.value;
  const addedIds = new Set(proposal.changes.flatMap((c) => (c.type === 'add_item' ? [c.item.id] : [])));
  // A point stays if its replacement was not approved.
  const applied = proposal.changes.filter((c) => c.type !== 'supersede_item' || addedIds.has(c.supersededByItemId ?? ''));
  if (!applied.length) return ok(project);

  let items: Item[] = [...project.items, ...applied.flatMap((c) => (c.type === 'add_item' ? [{ ...c.item, reviewStatus: 'reviewed' as const }] : []))];
  let decisions: Decision[] = [...project.decisions, ...applied.flatMap((c) => (c.type === 'add_decision' ? [c.decision] : []))];
  const replaced = new Map(applied.flatMap((c) => (c.type === 'supersede_item' ? [[c.itemId, c.supersededByItemId!] as const] : [])));
  for (const [oldId, id] of replaced) {
    const old = items.find((i) => i.id === oldId)!;
    decisions = release(decisions, old, items, true);
    items = items.map((i): Item =>
      i.id === oldId ? { ...i, lifecycle: 'superseded', linkedDecisionIds: [] }
        : i.id === id ? { ...i, linkedDecisionIds: unique([...i.linkedDecisionIds, ...old.linkedDecisionIds]) } : i);
  }
  const reopened = decisions;
  for (const c of applied) {
    if (c.type !== 'resolve_decision') continue;
    decisions = decisions.map((d): Decision => (d.id === c.decisionId ? { ...d, status: 'resolved', answer: c.nextAnswer, evidence: mergeEvidence(d.evidence, c.nextAnswer.evidence) } : d));
  }
  const resolved = new Set(applied.flatMap((c) => (c.type === 'resolve_decision' ? [c.decisionId] : [])));
  // Approving a firm point settles its flag. A tentative one still needs the client.
  const firm = new Set(items.filter((i) => addedIds.has(i.id) && i.commitment !== 'tentative').map((i) => i.id));
  const reviewFlags: ProjectState['reviewFlags'] = [
    ...project.reviewFlags.map((f) => (f.itemId && replaced.has(f.itemId) ? { ...f, status: 'resolved' as const } : f)),
    ...proposal.reviewFlags.filter((f) => f.itemId === null || addedIds.has(f.itemId)).map((f) => (f.itemId && firm.has(f.itemId) ? { ...f, status: 'resolved' as const } : f)),
  ];
  return commit(project, {
    ...syncLinks(items, decisions),
    sources: [...project.sources, proposal.source],
    recommendations: [...project.recommendations, ...applied.flatMap((c) => (c.type === 'add_recommendation' ? [c.recommendation] : []))],
    reviewFlags,
  }, {
    changes: [...applied, ...decisionChanges(project.decisions, reopened).filter((c) => c.type === 'reopen_decision' && !resolved.has(c.decisionId))],
    summary: 'Applied a client reply', sourceId: proposal.source.id, now, revisionId,
  });
}
