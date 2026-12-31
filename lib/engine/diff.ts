import { getChecklist } from '../checklists';
import type { AiChanges, Checklist, Item, Project, ProposedChange, Source } from '../schema';
import { syncRules } from './rules';
import {
  checklistQuestion,
  enforce,
  findQuote,
  isFirm,
  isSettled,
  resolveOptionAnswer,
  syncQuestions,
  uniqueId,
} from './shared';

/** Keeps only the changes whose quote is in the reply and whose target exists. */
export function checkChanges(project: Project, reply: Source, proposed: AiChanges): ProposedChange[] {
  const checklist = getChecklist(project.type);
  const decisions = new Map(checklist.decisions.map((d) => [d.key, d]));
  const keys = new Set([
    ...checklist.decisions.map((d) => d.key),
    ...project.questions.map((q) => q.decisionKey),
    ...project.items.flatMap((i) => (i.decisionKey ? [i.decisionKey] : [])),
  ]);

  return proposed.changes.flatMap((change, index): ProposedChange[] => {
    const span = findQuote(reply.text, change.quote);
    if (!span) return [];
    const evidence = { sourceId: reply.id, quote: reply.text.slice(span.start, span.end), ...span };
    const id = `${reply.id}-c${index + 1}`;
    const text = change.text?.trim();
    const decisionKey = change.decisionKey && keys.has(change.decisionKey) ? change.decisionKey : undefined;
    const before = project.items.find((i) => i.id === change.itemId);

    let draft: Item;
    if (change.op === 'add') {
      if (!text) return [];
      draft = {
        id,
        category: change.category ?? 'unclear',
        text,
        ...(decisionKey ? { decisionKey } : {}),
        evidence: [],
        origin: 'ai',
        editedByUser: false,
        needsReview: false,
        flags: [],
      };
    } else {
      if (!before) return [];
      const unbacked = before.category === 'missing' || before.category === 'suggested';
      const rewritten = change.op === 'revise' && !!text && text !== before.text;
      const { answer: _oldAnswer, ...rest } = before;
      draft = {
        ...rest,
        category: change.op === 'remove' ? 'excluded' : (change.category ?? (unbacked ? 'unclear' : before.category)),
        ...(rewritten ? { text, editedByUser: false } : {}),
        ...(change.op === 'revise' && decisionKey ? { decisionKey } : {}),
        origin: before.origin === 'freelancer' && !rewritten ? 'freelancer' : 'ai',
        needsReview: false,
        flags: [],
      };
    }

    const activeKey = draft.decisionKey;
    const decision = activeKey ? decisions.get(activeKey) : undefined;
    const resolvedAnswer =
      decision && change.op !== 'remove'
        ? resolveOptionAnswer(decision, draft.text, [evidence.quote], draft.category, change.answer)
        : decision && change.op === 'remove' && decision.options.length === 2 && decision.options.includes('Yes') && decision.options.includes('No')
          ? 'No'
          : undefined;
    if (resolvedAnswer) draft = { ...draft, answer: resolvedAnswer };

    const after = enforce({ ...draft, proposed: draft.category, evidence: [evidence] }, [reply]);
    const finalAnswer = resolvedAnswer ?? change.answer ?? undefined;
    return [
      {
        id,
        op: change.op,
        ...(before && change.op !== 'add' ? { itemId: before.id, before } : {}),
        after,
        evidence,
        ...(finalAnswer && activeKey ? { answer: finalAnswer } : {}),
      },
    ];
  });
}

/** Applies the changes the freelancer approved. Nothing is deleted except filled-in gaps. */
export function applyChanges(
  project: Project,
  reply: Source,
  approved: ProposedChange[],
  approvedAt: string,
  checklist: Checklist = getChecklist(project.type),
): Project {
  const sources = project.sources.some((s) => s.id === reply.id) ? project.sources : [...project.sources, { ...reply }];
  let items = project.items;
  let questions = project.questions;
  let history = project.history;
  const decisions = new Map(checklist.decisions.map((d) => [d.key, d]));

  for (const change of approved) {
    const span = findQuote(reply.text, change.evidence.quote);
    if (!span || history.some((h) => h.id === change.id)) continue;
    const evidence = { sourceId: reply.id, quote: reply.text.slice(span.start, span.end), ...span };
    const current = change.op === 'add' ? undefined : items.find((i) => i.id === change.itemId);
    if (change.op !== 'add' && !current) continue;

    const { category, proposed, needsReview, flags } = change.after;
    let draft: Item;
    if (change.op === 'add') {
      draft = { ...change.after, id: uniqueId(items, change.after.id) };
    } else if (change.op === 'remove') {
      // Keep the current wording, which may have been edited since the change was proposed.
      const { answer: _oldAnswer, ...rest } = current!;
      draft = {
        ...rest,
        category,
        proposed,
        needsReview,
        flags,
        ...(change.after.answer ? { answer: change.after.answer } : {}),
      };
    } else {
      draft = { ...change.after, id: current!.id };
    }
    if (change.answer && !draft.answer && change.op !== 'remove') {
      draft = { ...draft, answer: change.answer };
    }
    const after = enforce({ ...draft, evidence: [evidence] }, sources);

    const previous = items;
    items = current ? items.map((i) => (i.id === current.id ? after : i)) : [...items, after];
    const key = after.decisionKey;
    if (key && after.evidence.length > 0) {
      items = items.filter((i) => i.id === after.id || i.decisionKey !== key || i.category !== 'missing');
    }
    for (const touched of new Set([current?.decisionKey, key])) {
      if (!touched) continue;
      const was = isSettled(previous, touched);
      const now = isSettled(items, touched);
      questions = syncQuestions(questions, previous, items, touched);
      if (was && !now && !questions.some((q) => q.decisionKey === touched)) {
        const decision = decisions.get(touched);
        if (decision) questions = [...questions, checklistQuestion(decision, 'open')];
      }
    }
    // The client has now settled it, even if it was already settled or reopened before.
    if (key && isFirm(after.category) && !after.needsReview) {
      questions = questions.map((q) =>
        q.decisionKey === key && q.status === 'open' ? { ...q, status: 'answered' as const } : q,
      );
    }
    history = [
      ...history,
      {
        id: change.id,
        op: change.op,
        itemId: after.id,
        ...(current ? { before: current } : {}),
        after,
        evidence,
        approvedAt,
      },
    ];
  }

  if (history === project.history) return project;
  return syncRules(project, { ...project, sources, items, questions, history }, checklist);
}
