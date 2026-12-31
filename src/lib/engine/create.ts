import type { Decision, Dependency, ExtractionDraft, Item, ProjectState, Recommendation, ReviewFlag, Source } from '@/lib/contracts';
import { getChecklist } from './checklists';
import type { Checklist } from './checklists/types';
import { propagateDependencies } from './propagate';
import { chooseOption, clip, hedged, locate, slug } from './shared';

/** Checklist points clear enough to match even when the model left out the key. */
const INFER: [key: string, pattern: RegExp][] = [
  ['order_method', /\b(?:orders?|ordering)\b.*\b(?:whatsapp|online\s+cart|phone\s+call)\b|\b(?:whatsapp|online\s+cart|phone\s+call)\b.*\b(?:orders?|ordering)\b/i],
  ['music', /\b(?:trendy|upbeat|lo-?fi|cinematic|instrumental|trending|no)\s+(?:music|soundtrack|bgm)\b/i],
  ['branding', /\b(?:brand\s+colou?rs?|colou?r\s+palette|brand\s+fonts?|brand\s+guidelines)\b/i],
  ['voiceover', /\b(?:voice[- ]?over|narration)\b/i],
];

export function detectGaps(checklist: Checklist): Decision[] {
  return checklist.decisions.map((d) => ({
    id: `d-${d.key}`,
    title: d.label,
    question: d.question,
    linkedItemIds: [],
    evidence: [],
    origin: 'missing',
    impact: d.impact,
    status: d.active ? 'open' : 'deactivated',
    options: d.options.map((label) => ({ id: slug(label), label })),
    answer: null,
  }));
}

function dependenciesFrom(checklist: Checklist): Dependency[] {
  const onByDefault = new Set(checklist.decisions.filter((d) => d.active).map((d) => d.key));
  return checklist.rules.map((rule, i) => ({
    id: `dep-${i + 1}`,
    triggerDecisionId: `d-${rule.when.key}`,
    condition: { operator: 'equals', optionId: slug(rule.when.answer) },
    effects: [
      // "Activate" only means something for a decision that starts off.
      ...(rule.on ?? []).filter((k) => !onByDefault.has(k)).map((k) => ({ targetType: 'decision' as const, targetId: `d-${k}`, action: 'activate' as const })),
      ...(rule.off ?? []).map((k) => ({ targetType: 'decision' as const, targetId: `d-${k}`, action: 'deactivate' as const })),
      ...(rule.reopen ?? []).map((k) => ({ targetType: 'decision' as const, targetId: `d-${k}`, action: 'reopen' as const })),
    ],
  }));
}

/** Checks the model's quotes. Claims without a real quote are set aside, never turned into items. */
export function validateExtraction(draft: ExtractionDraft, source: Source) {
  const rejected: string[] = [];
  const requirements = draft.requirements.flatMap((r) => {
    if (!clip(r.title)) return [];
    const evidence = locate(source, r.quote);
    if (!evidence) {
      rejected.push(clip(r.title));
      return [];
    }
    const isHedge = hedged(evidence, [source]);
    return [{ ...r, evidence, isHedge, commitment: isHedge ? ('tentative' as const) : r.commitment }];
  });
  return { requirements, rejected };
}

export function createProjectState(input: {
  projectId: string;
  source: Source;
  draft: ExtractionDraft;
  now: string;
  checklist?: Checklist;
}): ProjectState {
  const { source, draft, now } = input;
  const checklist = input.checklist ?? getChecklist(draft.projectType);
  const { requirements, rejected } = validateExtraction(draft, source);
  const items: Item[] = [];
  const flags: ReviewFlag[] = [];
  let decisions = detectGaps(checklist);
  const clashed = new Set<string>();
  const flag = (itemId: string | null, reason: string) =>
    flags.push({ id: `${source.id}-f${flags.length + 1}`, itemId, reason: clip(reason), status: 'open' });

  rejected.forEach((title) => flag(null, `Set aside, no matching quote: ${title}`));

  requirements.forEach((r, i) => {
    const item: Item = {
      id: `${source.id}-i${i + 1}`,
      title: clip(r.title),
      description: r.description.trim().slice(0, 2000),
      provenance: 'client-quoted',
      commitment: r.commitment,
      specStatus: 'actionable',
      lifecycle: 'active',
      reviewStatus: 'pending',
      evidence: [r.evidence],
      linkedDecisionIds: [],
    };
    if (r.isHedge) flag(item.id, 'Hedged wording: check before treating as agreed');

    const combined = `${item.title} ${r.evidence.quote}`;
    const key = decisions.some((d) => d.id === `d-${r.decisionKey}`)
      ? r.decisionKey
      : item.commitment === 'tentative'
        ? null
        : (INFER.find(([k, pattern]) => pattern.test(combined) && decisions.some((d) => d.id === `d-${k}` && !d.linkedItemIds.length))?.[0] ?? null);
    const decision = decisions.find((d) => d.id === `d-${key}`);

    if (decision) {
      const settles = item.commitment !== 'tentative';
      const option = settles ? chooseOption(decision, item.commitment, r.optionLabel, item.title, r.evidence.quote) : null;
      // Two different choices from the same message are a question, not an answer.
      const clash = settles && (clashed.has(decision.id) || (!!option && !!decision.answer?.optionId && decision.answer.optionId !== option.id));
      if (clash) clashed.add(decision.id);
      // A switched-off question keeps the answer, ready for when it applies.
      const status = decision.status === 'deactivated' ? decision.status : clash ? 'open' : 'resolved';
      const updated: Decision = {
        ...decision,
        linkedItemIds: [...decision.linkedItemIds, item.id].slice(-50),
        evidence: [...decision.evidence, r.evidence].slice(-20),
        origin: clash ? 'tension' : settles ? decision.origin : 'ambiguity',
        ...(clash
          ? { status, answer: null }
          : settles
            ? { status, answer: { optionId: option?.id ?? null, text: option?.label ?? item.title, evidence: [r.evidence] } }
            : {}),
      };
      decisions = decisions.map((d) => (d.id === decision.id ? updated : d));
      item.linkedDecisionIds = [decision.id];
    } else if (item.commitment === 'tentative') {
      const id = `d-${item.id}`;
      decisions.push({
        id, title: item.title, question: clip(`Can you confirm: ${item.title.replace(/[.?!]+$/, '')}?`), linkedItemIds: [item.id],
        evidence: [r.evidence], origin: 'ambiguity', impact: 'effort-shaping', status: 'open', options: [], answer: null,
      });
      item.linkedDecisionIds = [id];
    }
    items.push(item);
  });

  // Questions the model found beyond the checklist.
  for (const q of draft.questions) {
    const id = `d-${slug(q.key)}`;
    const settled = decisions.some((d) => d.status === 'resolved' && (id === d.id || id.startsWith(`${d.id}-`)));
    if (!clip(q.question) || settled || decisions.some((d) => d.id === id)) continue;
    const evidence = locate(source, q.quote);
    decisions.push({
      id, title: clip(q.title) || clip(q.question), question: clip(q.question), linkedItemIds: [], evidence: evidence ? [evidence] : [],
      origin: evidence ? q.origin : 'missing', impact: q.impact, status: 'open',
      options: [...new Map(q.options.map((o) => clip(o)).filter(Boolean).map((label) => [slug(label), { id: slug(label), label }])).values()], answer: null,
    });
  }

  const recommendations: Recommendation[] = draft.recommendations
    .filter((r) => clip(r.title))
    .map((r, i) => ({ id: `${source.id}-r${i + 1}`, title: clip(r.title), description: r.description.trim().slice(0, 2000), category: r.category, status: 'pending' }));

  return propagateDependencies({
    schemaVersion: 1,
    id: input.projectId,
    title: items[0]?.title ?? 'Untitled project',
    version: 0,
    createdAt: now,
    updatedAt: now,
    sources: [source],
    items,
    decisions,
    dependencies: dependenciesFrom(checklist),
    recommendations,
    revisions: [],
    reviewFlags: flags,
  });
}
