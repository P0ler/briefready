import type { Item, Project } from '../schema';
import { orderQuestions } from './priority';
import { isFirm, isSettled } from './shared';

const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();

/** Edited text is marked so it is never read as the client's words. */
const wording = (item: Item) => oneLine(item.text) + (item.editedByUser ? ' (my wording)' : '');

const note = (answer: string) => ` (my note, not confirmed: ${oneLine(answer)})`;

export function compileBrief(project: Project): {
  brief: { heading: string; lines: string[] }[];
  deliverables: string[];
  questions: string[];
  exclusions: string[];
} {
  // Firm categories need proof and no pending review; anything else is still to be confirmed.
  const proven = (i: Item) => isFirm(i.category) && i.evidence.length > 0 && !i.needsReview;
  const agreed = project.items.filter((i) => i.category === 'confirmed' && proven(i));
  const excluded = project.items.filter((i) => i.category === 'excluded' && proven(i));
  const pending = project.items.filter(
    (i) => i.category === 'unclear' || i.category === 'missing' || (isFirm(i.category) && !proven(i)),
  );
  const suggested = project.items.filter((i) => i.category === 'suggested');

  const noted = new Set<string>();
  const toConfirm = pending.map((item) => {
    const question = project.questions.find((q) => q.decisionKey === item.decisionKey);
    if (!question?.answer || question.status !== 'answered' || noted.has(question.id)) return wording(item);
    noted.add(question.id);
    return wording(item) + note(question.answer);
  });
  for (const q of project.questions) {
    if (q.status === 'answered' && q.answer && !noted.has(q.id) && !isSettled(project.items, q.decisionKey)) {
      toConfirm.push(oneLine(q.text) + note(q.answer));
    }
  }

  const open = orderQuestions(project.questions.filter((q) => q.status === 'open'));
  const covered = new Set(project.questions.filter((q) => q.status !== 'off').map((q) => q.decisionKey));
  const followUps = pending
    .filter((i) => i.category !== 'missing' && !(i.decisionKey && covered.has(i.decisionKey)))
    .map((i) => `Can you confirm: ${oneLine(i.text).replace(/[.?!]+$/, '')}?`);

  return {
    brief: [
      { heading: 'Agreed', lines: agreed.map(wording) },
      { heading: 'To be confirmed', lines: toConfirm },
      { heading: 'Suggestions (not agreed)', lines: suggested.map(wording) },
    ].filter((section) => section.lines.length > 0),
    deliverables: agreed.map(wording),
    questions: [...open.map((q) => oneLine(q.text)), ...followUps],
    exclusions: excluded.map(wording),
  };
}

export function toText(project: Project): string {
  const { brief, deliverables, questions, exclusions } = compileBrief(project);
  const section = (heading: string, lines: string[]) => (lines.length ? [[heading, ...lines].join('\n')] : []);
  const bullets = (lines: string[]) => lines.map((line) => `- ${line}`);
  return [
    ...brief.flatMap((s) => section(s.heading, bullets(s.lines))),
    ...section('Deliverables', deliverables.map((line) => `[ ] ${line}`)),
    ...section('Questions', questions.map((line, i) => `${i + 1}. ${line}`)),
    ...section('Exclusions', bullets(exclusions)),
  ].join('\n\n');
}
