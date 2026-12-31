import type { Checklist, Project, Question, Rule } from '../schema';
import { checklistQuestion, isSettled, missingItem } from './shared';

const norm = (value: string) => value.trim().toLowerCase();

/** Which decisions apply, and which rules fire, given only the current answers. */
function evaluate(questions: Question[], checklist: Checklist) {
  const answers = new Map(
    questions.flatMap((q) => (q.answer === undefined ? [] : [[q.decisionKey, norm(q.answer)] as const])),
  );
  const defaults = checklist.decisions.filter((d) => d.active).map((d) => d.key);
  let active = new Set(defaults);
  const fires = (rule: Rule) => active.has(rule.when.key) && answers.get(rule.when.key) === norm(rule.when.answer);

  // Repeat so chains settle. The limit stops rules that contradict each other from looping.
  for (let pass = 0; pass <= checklist.decisions.length; pass++) {
    const next = new Set(defaults);
    for (const rule of checklist.rules.filter(fires)) {
      rule.off?.forEach((key) => next.delete(key));
      rule.on?.forEach((key) => next.add(key));
    }
    const stable = next.size === active.size && [...next].every((key) => active.has(key));
    active = next;
    if (stable) break;
  }
  return { active, fired: checklist.rules.filter(fires) };
}

/**
 * Records the freelancer's own note and applies the checklist rules. An empty answer clears it.
 * Items are never confirmed here.
 */
export function answerQuestion(project: Project, questionId: string, answer: string, checklist: Checklist): Project {
  const target = project.questions.find((q) => q.id === questionId);
  if (!target || target.status === 'off') return project;

  const value = answer.trim();
  const { answer: _previous, ...bare } = target;
  const updated: Question = value
    ? { ...bare, status: 'answered', answer: value }
    : { ...bare, status: isSettled(project.items, target.decisionKey) ? 'answered' : 'open' };

  let questions = project.questions.map((q) => (q.id === questionId ? updated : q));
  let items = project.items;
  const before = evaluate(project.questions, checklist);
  const after = evaluate(questions, checklist);

  // Only decisions whose on/off state changed are touched, so earlier rejections stay rejected.
  for (const decision of checklist.decisions) {
    const { key } = decision;
    const on = after.active.has(key);
    if (on === before.active.has(key)) continue;
    const existing = questions.find((q) => q.decisionKey === key);
    if (!on) {
      questions = questions.map((q): Question => (q.decisionKey === key ? { ...q, status: 'off' } : q));
      items = items.filter((i) => i.decisionKey !== key || i.category !== 'missing' || i.editedByUser);
      continue;
    }
    const settled = isSettled(items, key);
    const status = settled || existing?.answer !== undefined ? 'answered' : 'open';
    if (existing) questions = questions.map((q): Question => (q.decisionKey === key ? { ...q, status } : q));
    else if (!settled) questions = [...questions, checklistQuestion(decision, status)];
    if (!items.some((i) => i.decisionKey === key)) items = [...items, missingItem(items, key, decision.label)];
  }

  // A reopened question is "open" but keeps its old answer, so undoing the trigger can restore it.
  const reopenedBy = (rules: Rule[]) => new Set(rules.flatMap((r) => r.reopen ?? []));
  const newly = reopenedBy(after.fired.filter((r) => !before.fired.includes(r)));
  const lapsed = reopenedBy(before.fired.filter((r) => !after.fired.includes(r)));
  const still = reopenedBy(after.fired);
  questions = questions.map((q): Question => {
    if (q.id === questionId) return q;
    if (newly.has(q.decisionKey) && q.status === 'answered') return { ...q, status: 'open' };
    const restorable = q.answer !== undefined || isSettled(items, q.decisionKey);
    if (lapsed.has(q.decisionKey) && !still.has(q.decisionKey) && q.status === 'open' && restorable) {
      return { ...q, status: 'answered' };
    }
    return q;
  });

  return { ...project, items, questions };
}
