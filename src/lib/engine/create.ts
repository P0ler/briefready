import {
  ExtractionDraftSchema,
  type CreateProjectStateInput, type Decision, type Dependency, type EngineResult, type ExtractionDecisionCandidate, type ExtractionDraft,
  type Item, type ProjectState, type ReviewFlag, type Source,
} from '@/lib/contracts';
import { getChecklist, type Checklist, type ProjectType } from './checklists';
import { hasCycle, propagate } from './propagate';
import { answerFrom, clip, confirmQuestion, fail, hedged, idMaker, locateAll, mergeEvidence, ok, slug, syncLinks, unique } from './shared';

export const HEDGE_REASON = 'Hedged wording: check before treating as agreed';
const CHECKLIST_ID = /^(website|design|video)\./;

/** Checklist points clear enough to match even when the model left out the link. */
const INFER: [key: string, pattern: RegExp][] = [
  ['order_method', /\b(?:orders?|ordering)\b.*\b(?:whatsapp|online\s+cart|phone\s+call)\b|\b(?:whatsapp|online\s+cart|phone\s+call)\b.*\b(?:orders?|ordering)\b/i],
  ['music', /\b(?:trendy|upbeat|lo-?fi|cinematic|instrumental|trending|no)\s+(?:music|soundtrack|bgm)\b/i],
  ['branding', /\b(?:brand\s+colou?rs?|colou?r\s+palette|brand\s+fonts?|brand\s+guidelines)\b/i],
  ['voiceover', /\b(?:voice[- ]?over|narration)\b/i],
];

function inferType(draft: ExtractionDraft, text: string): ProjectType {
  const ids = [...draft.decisions.map((d) => d.tempId), ...draft.items.flatMap((i) => i.linkedDecisionTempIds)];
  const count = (type: ProjectType) => ids.filter((id) => id.startsWith(`${type}.`)).length;
  const best = (['website', 'design', 'video'] as const).reduce((a, b) => (count(b) > count(a) ? b : a));
  if (count(best)) return best;
  if (/\b(?:web\s?sites?|site|landing page|online (?:store|shop)|web ?app)\b/i.test(text)) return 'website';
  if (/\b(?:videos?|reels?|footage|youtube)\b/i.test(text)) return 'video';
  return /\b(?:logo|posters?|flyers?|packaging|banners?|brochure|social media posts?)\b/i.test(text) ? 'design' : 'website';
}

/**
 * Checks the model's quotes and makes its IDs unique. Points without a real quote are set aside,
 * and hedged points become tentative.
 */
export function validateExtraction(source: Source, input: ExtractionDraft): EngineResult<{ draft: ExtractionDraft; reviewFlags: ReviewFlag[] }> {
  const parsed = ExtractionDraftSchema.safeParse(input);
  if (!parsed.success) return fail('INVALID_SCHEMA', 'The analysis has the wrong shape.');
  const draft = parsed.data;
  const reviewFlags: ReviewFlag[] = [];
  const flag = (itemId: string | null, reason: string) => reviewFlags.push({ id: `flag_${reviewFlags.length + 1}`, itemId, reason, status: 'open' });
  const newId = idMaker([]);
  const itemIds = new Map<string, string>();
  const decisionIds = new Map<string, string>();

  const items = draft.items.flatMap((item) => {
    const evidence = locateAll(source, item.evidenceQuotes);
    const title = clip(item.title) || clip(evidence[0]?.quote ?? '');
    if (!evidence.length) {
      flag(null, `Set aside, no matching quote: ${title || 'untitled point'}`);
      return [];
    }
    const tempId = newId(CHECKLIST_ID.test(item.tempId) ? `item_${item.tempId}` : item.tempId);
    if (!itemIds.has(item.tempId)) itemIds.set(item.tempId, tempId);
    const hedge = hedged(evidence, [source]);
    if (hedge) flag(tempId, HEDGE_REASON);
    return [{ ...item, tempId, title, evidenceQuotes: evidence.map((e) => e.quote), commitment: hedge ? ('tentative' as const) : item.commitment }];
  });
  const decisions = draft.decisions.flatMap((d) => {
    if (decisionIds.has(d.tempId) || !clip(d.question)) return [];
    const tempId = newId(d.tempId);
    decisionIds.set(d.tempId, tempId);
    const evidenceQuotes = locateAll(source, d.evidenceQuotes).map((e) => e.quote);
    return [{
      ...d, tempId, evidenceQuotes, title: clip(d.title) || clip(d.question), question: clip(d.question),
      origin: evidenceQuotes.length ? d.origin : ('missing' as const),
      linkedItemTempIds: d.linkedItemTempIds.flatMap((id) => itemIds.get(id) ?? []),
      options: d.options.filter((o, i) => clip(o.label) && d.options.findIndex((x) => x.tempId === o.tempId) === i),
    }];
  });
  const decisionId = (id: string) => decisionIds.get(id) ?? id;
  return ok({
    draft: {
      ...draft,
      items: items.map((i) => ({ ...i, linkedDecisionTempIds: unique(i.linkedDecisionTempIds.map(decisionId)) })),
      decisions,
      dependencies: draft.dependencies.map((d) => ({
        ...d,
        triggerDecisionTempId: decisionId(d.triggerDecisionTempId),
        effects: d.effects.map((e) => ({ ...e, targetTempId: e.targetType === 'item' ? (itemIds.get(e.targetTempId) ?? '') : decisionId(e.targetTempId) })),
      })),
    },
    reviewFlags,
  }, reviewFlags.map((f) => f.reason));
}

export const decisionFrom = (c: ExtractionDecisionCandidate, id: string, linkedItemIds: string[], source: Source): Decision => {
  const evidence = locateAll(source, c.evidenceQuotes);
  return {
    id, title: clip(c.title) || clip(c.question), question: clip(c.question), linkedItemIds, evidence,
    origin: evidence.length ? c.origin : 'missing', impact: c.impact, status: 'open',
    options: c.options.filter((o, i) => c.options.findIndex((x) => x.tempId === o.tempId) === i).map((o) => ({ id: o.tempId, label: o.label })), answer: null,
  };
};

const checklistDecisions = ({ type, decisions }: Checklist): Decision[] =>
  decisions.map((d) => ({
    id: `${type}.${d.key}`, title: d.label, question: d.question, linkedItemIds: [], evidence: [], origin: 'missing', impact: d.impact,
    status: 'open', options: d.options.map((label) => ({ id: slug(label), label })), answer: null,
  }));

function checklistRules({ type, decisions, rules }: Checklist): Omit<Dependency, 'id'>[] {
  const onByDefault = new Set(decisions.filter((d) => d.active).map((d) => d.key));
  const effect = (action: 'activate' | 'deactivate' | 'reopen') => (key: string) => ({ targetType: 'decision' as const, targetId: `${type}.${key}`, action });
  return rules.map((rule) => ({
    triggerDecisionId: `${type}.${rule.when.key}`,
    condition: { operator: 'equals', optionId: slug(rule.when.answer) },
    effects: [
      // "Activate" only means something for a decision that starts off.
      ...(rule.on ?? []).filter((k) => !onByDefault.has(k)).map(effect('activate')),
      ...(rule.off ?? []).map(effect('deactivate')),
      ...(rule.reopen ?? []).map(effect('reopen')),
    ],
  }));
}

/** Answers a checklist question from the firm points linked to it. Two different choices are a question, not an answer. */
function settle(decision: Decision, items: Item[]): Decision {
  const linked = items.filter((i) => decision.linkedItemIds.includes(i.id));
  if (!linked.length) return decision;
  const evidence = mergeEvidence(decision.evidence, linked.flatMap((i) => i.evidence));
  const answers = linked.filter((i) => i.commitment !== 'tentative').map((i) => answerFrom(decision, i));
  if (!answers.length) return { ...decision, evidence, origin: decision.origin === 'missing' ? 'ambiguity' : decision.origin };
  const chosen = answers.find((a) => a.optionId);
  const clash = answers.some((a) => a.optionId && a.optionId !== chosen?.optionId);
  if (clash || (decision.origin === 'tension' && !chosen)) return { ...decision, evidence, origin: 'tension' };
  return { ...decision, evidence, status: 'resolved', answer: chosen ?? answers[0]! };
}

export function createProjectState({ projectId, source, draft: input, now }: CreateProjectStateInput): EngineResult<ProjectState> {
  const checked = validateExtraction(source, input);
  if (!checked.ok) return checked;
  const { draft, reviewFlags } = checked.value;
  const warnings = [...checked.warnings];
  const checklist = getChecklist(inferType(draft, source.text));
  const standard = checklistDecisions(checklist);
  const isStandard = (id: string) => standard.some((d) => d.id === id);

  const points = draft.items.map((c): Item => {
    const known = c.linkedDecisionTempIds.filter((id) => isStandard(id) || draft.decisions.some((d) => d.tempId === id));
    const asked = known.length || c.commitment === 'tentative' || draft.decisions.some((d) => d.linkedItemTempIds.includes(c.tempId));
    const inferred = asked ? undefined : INFER.find(([key, pattern]) => isStandard(`${checklist.type}.${key}`) && pattern.test([c.title, ...c.evidenceQuotes].join(' ')));
    return {
      id: c.tempId, title: c.title, description: c.description.trim().slice(0, 2000), provenance: 'client-quoted', commitment: c.commitment,
      specStatus: c.specStatus, lifecycle: 'active', reviewStatus: 'pending', evidence: locateAll(source, c.evidenceQuotes),
      linkedDecisionIds: inferred ? [`${checklist.type}.${inferred[0]}`] : known,
    };
  });
  const linked = syncLinks(points, [
    ...draft.decisions.filter((d) => !isStandard(d.tempId)).map((d) => decisionFrom(d, d.tempId, d.linkedItemTempIds, source)),
    ...standard.map((d): Decision => {
      const c = draft.decisions.find((x) => x.tempId === d.id);
      return c ? { ...d, linkedItemIds: c.linkedItemTempIds, evidence: locateAll(source, c.evidenceQuotes), origin: c.origin } : d;
    }),
  ]);
  const settled = linked.decisions.map((d) => (isStandard(d.id) ? settle(d, linked.items) : d));
  const newId = idMaker([...linked.items, ...settled].map((x) => x.id));
  const unasked = linked.items.filter((i) => i.commitment === 'tentative' && !i.linkedDecisionIds.length);
  const { items, decisions } = syncLinks(linked.items, [...settled, ...unasked.map((i) => confirmQuestion(newId(`confirm_${i.id}`), i))]);

  const has = { item: new Set(items.map((i) => i.id)), decision: new Set(decisions.map((d) => d.id)) };
  const rules = checklistRules(checklist);
  let dependencies = rules.map((d, i): Dependency => ({ id: `dep_${i + 1}`, ...d }));
  for (const c of draft.dependencies) {
    const trigger = decisions.find((d) => d.id === c.triggerDecisionTempId);
    const label = draft.decisions.find((d) => d.tempId === trigger?.id)?.options.find((o) => o.tempId === c.condition.optionTempId)?.label;
    const option = trigger?.options.find((o) => o.id === c.condition.optionTempId) ?? trigger?.options.find((o) => label && o.id === slug(label));
    const effects = c.effects.filter((e) => has[e.targetType].has(e.targetTempId)).map(({ targetTempId, ...e }) => ({ ...e, targetId: targetTempId })) as Dependency['effects'];
    const next = trigger && option && effects.length
      ? [...dependencies, { id: `dep_${dependencies.length + 1}`, triggerDecisionId: trigger.id, condition: { operator: c.condition.operator, optionId: option.id }, effects }]
      : null;
    if (next && !hasCycle(next)) dependencies = next;
    else warnings.push('A dependency rule was ignored because it was not valid.');
  }

  return ok(propagate({
    schemaVersion: 1, id: projectId, title: clip(draft.projectTitle) || 'Untitled project', version: 1, createdAt: now, updatedAt: now,
    sources: [source], items, decisions, dependencies,
    recommendations: draft.recommendations.map((r, i) => ({ ...r, id: `rec_${i + 1}`, status: 'pending' })),
    revisions: [{ id: `rev_${source.id}`, sourceId: source.id, createdAt: now, summary: 'Read the first client message', changes: [] }],
    reviewFlags,
  }), warnings);
}
