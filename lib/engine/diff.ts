import type { AiChanges, Item, Project, ProposedChange, Source } from '../schema';
import { enforce, findQuote, isFirm, syncQuestions, uniqueId } from './shared';

/** Keeps only the changes whose quote is in the reply and whose target exists. */
export function checkChanges(project: Project, reply: Source, proposed: AiChanges): ProposedChange[] {
  const keys = new Set([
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
      draft = {
        ...before,
        category: change.op === 'remove' ? 'excluded' : (change.category ?? (unbacked ? 'unclear' : before.category)),
        ...(rewritten ? { text, editedByUser: false } : {}),
        ...(change.op === 'revise' && decisionKey ? { decisionKey } : {}),
        origin: before.origin === 'freelancer' && !rewritten ? 'freelancer' : 'ai',
        needsReview: false,
        flags: [],
      };
    }

    const after = enforce({ ...draft, proposed: draft.category, evidence: [evidence] }, [reply]);
    return [{ id, op: change.op, ...(before && change.op !== 'add' ? { itemId: before.id, before } : {}), after, evidence, ...(change.answer && decisionKey ? { answer: change.answer } : {}) }];
  });
}

/** Applies the changes the freelancer approved. Nothing is deleted except filled-in gaps. */
export function applyChanges(
  project: Project,
  reply: Source,
  approved: ProposedChange[],
  approvedAt: string,
): Project {
  const sources = project.sources.some((s) => s.id === reply.id) ? project.sources : [...project.sources, { ...reply }];
  let items = project.items;
  let questions = project.questions;
  let history = project.history;

  for (const change of approved) {
    const span = findQuote(reply.text, change.evidence.quote);
    if (!span || history.some((h) => h.id === change.id)) continue;
    const evidence = { sourceId: reply.id, quote: reply.text.slice(span.start, span.end), ...span };
    const current = change.op === 'add' ? undefined : items.find((i) => i.id === change.itemId);
    if (change.op !== 'add' && !current) continue;

    const { category, proposed, needsReview, flags } = change.after;
    const draft: Item =
      change.op === 'add'
        ? { ...change.after, id: uniqueId(items, change.after.id) }
        : change.op === 'remove'
          ? // Keep the current wording, which may have been edited since the change was proposed.
            { ...current!, category, proposed, needsReview, flags }
          : { ...change.after, id: current!.id };
    const after = enforce({ ...draft, evidence: [evidence] }, sources);

    const previous = items;
    items = current ? items.map((i) => (i.id === current.id ? after : i)) : [...items, after];
    const key = after.decisionKey;
    if (key && after.evidence.length > 0) {
      items = items.filter((i) => i.id === after.id || i.decisionKey !== key || i.category !== 'missing');
    }
    for (const touched of new Set([current?.decisionKey, key])) {
      if (touched) questions = syncQuestions(questions, previous, items, touched);
    }
    // The client has now settled it, even if it was already settled or reopened before.
    if (key && isFirm(after.category)) {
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
  return { ...project, sources, items, questions, history };
}
