import { getChecklist } from '../checklists';
import type { AiProposal, Checklist, Item, Project, ProjectType, Question, Source } from '../schema';
import { evaluateRules, syncRules } from './rules';
import {
  checklistQuestion,
  enforce,
  inferDecisionKey,
  isFirm,
  isSettled,
  missingItem,
  resolveOptionAnswer,
  syncQuestions,
} from './shared';

export function buildProject(input: {
  type: ProjectType;
  source: Source;
  proposal: AiProposal;
  checklist: Checklist;
}): Project {
  const { type, source, proposal, checklist } = input;
  const project: Project = { version: 1, type, sources: [{ ...source }], items: [], questions: [], history: [] };
  if (!proposal.isProjectRequest) return project;

  const decisions = new Map(checklist.decisions.map((d) => [d.key, d]));
  const extras = proposal.extraDecisions.filter(
    (extra, i, all) =>
      extra.key && extra.question.trim() && !decisions.has(extra.key) && all.findIndex((e) => e.key === extra.key) === i,
  );
  const known = new Set([...decisions.keys(), ...extras.map((e) => e.key)]);

  const items: Item[] = [];
  const missingText = new Map<string, string>();
  const pointAnswers = new Map<string, string | null | undefined>();
  proposal.points.forEach((point, i) => {
    const text = point.text.trim();
    if (!text) return;
    const decisionKey = point.decisionKey && known.has(point.decisionKey) ? point.decisionKey : undefined;
    // A missing checklist decision is represented by the checklist's own placeholder, added below.
    if (point.category === 'missing' && decisionKey && decisions.has(decisionKey)) {
      missingText.set(decisionKey, text);
      return;
    }
    const quote = point.quote?.trim();
    const enforced = enforce(
      {
        id: `${source.id}-p${i + 1}`,
        category: point.category,
        text,
        ...(decisionKey ? { decisionKey } : {}),
        evidence: quote ? [{ sourceId: source.id, quote, start: 0, end: 0 }] : [],
        origin: 'ai',
        editedByUser: false,
        needsReview: false,
        proposed: point.category,
        flags: [],
      },
      [source],
    );
    pointAnswers.set(enforced.id, point.answer);
    items.push(enforced);
  });

  // Infer missing checklist decisionKeys for clear, verified firm points and resolve canonical answers.
  const takenKeys = new Set(items.flatMap((item) => (item.decisionKey ? [item.decisionKey] : [])));
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const inferred = item.decisionKey ? undefined : inferDecisionKey(item, checklist, takenKeys);
    const key = item.decisionKey ?? inferred;
    if (inferred) takenKeys.add(inferred);
    const decision = key ? decisions.get(key) : undefined;
    const answer = decision
      ? resolveOptionAnswer(
          decision,
          item.text,
          item.evidence.map((e) => e.quote),
          item.category,
          pointAnswers.get(item.id),
        )
      : undefined;
    if (inferred || answer) {
      items[i] = {
        ...item,
        ...(inferred ? { decisionKey: inferred } : {}),
        ...(answer ? { answer } : {}),
      };
    }
  }

  // Evaluate conditional question rules from choices backed by verified quotes.
  const { active } = evaluateRules([], checklist, items);

  const questions: Question[] = [];
  for (const decision of checklist.decisions) {
    const { key } = decision;
    if (isSettled(items, key)) continue;
    const on = active.has(key);
    questions.push(checklistQuestion(decision, on ? 'open' : 'off'));
    if (on && !items.some((i) => i.decisionKey === key)) {
      items.push(missingItem(items, key, missingText.get(key) ?? decision.label));
    }
  }

  const settledChecklistKeys = checklist.decisions.filter((d) => isSettled(items, d.key)).map((d) => d.key);
  for (const extra of extras) {
    if (isSettled(items, extra.key)) continue;
    if (settledChecklistKeys.some((k) => extra.key === k || extra.key.startsWith(`${k}_`))) continue;
    questions.push({
      id: `q-${extra.key}`,
      decisionKey: extra.key,
      text: extra.question.trim(),
      options: [...extra.options],
      impact: extra.impact,
      status: 'open',
      aiFound: true,
    });
  }

  return { ...project, items, questions };
}

export function acceptItem(project: Project, id: string, checklist: Checklist = getChecklist(project.type)): Project {
  const item = project.items.find((i) => i.id === id);
  if (!item) return project;
  const wanted = item.proposed ?? item.category;
  const unproven = isFirm(wanted) && (item.evidence.length === 0 || item.origin === 'freelancer');
  const category = unproven ? 'unclear' : wanted;
  const decision = item.decisionKey ? checklist.decisions.find((d) => d.key === item.decisionKey) : undefined;
  const answer =
    item.answer ??
    (decision && isFirm(category) && item.evidence.length > 0
      ? resolveOptionAnswer(
          decision,
          item.text,
          item.evidence.map((e) => e.quote),
          category,
        )
      : undefined);
  const accepted: Item = { ...item, category, needsReview: false, ...(answer ? { answer } : {}) };
  const items = project.items.map((i) => (i.id === id ? accepted : i));
  const questions = item.decisionKey
    ? syncQuestions(project.questions, project.items, items, item.decisionKey)
    : project.questions;
  return syncRules(project, { ...project, items, questions }, checklist);
}

export function editItem(project: Project, id: string, text: string): Project {
  const next = text.trim();
  const item = project.items.find((i) => i.id === id);
  if (!item || !next || next === item.text) return project;
  return {
    ...project,
    items: project.items.map((i) => (i.id === id ? { ...i, text: next, editedByUser: true } : i)),
  };
}

export function rejectItem(project: Project, id: string, checklist: Checklist = getChecklist(project.type)): Project {
  const item = project.items.find((i) => i.id === id);
  if (!item) return project;
  const items = project.items.filter((i) => i.id !== id);
  const key = item.decisionKey;
  if (!key) return { ...project, items };
  let questions = syncQuestions(project.questions, project.items, items, key);
  // Rejecting a checklist gap says the decision does not matter, so stop asking it.
  if (item.origin === 'checklist' && item.category === 'missing' && !items.some((i) => i.decisionKey === key)) {
    questions = questions.filter((q) => q.decisionKey !== key || q.answer !== undefined);
  }
  return syncRules(project, { ...project, items, questions }, checklist);
}
