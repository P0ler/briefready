import type { Project, Question } from '../schema';
import { enforce, findAll, isSettled } from './shared';

export { findQuote } from './shared';

/** Re-applies the evidence rules to a project from outside, such as an imported JSON file. */
export function reverify(project: Project): Project {
  const items = project.items.map((item) => enforce(item, project.sources));
  const questions = project.questions.map((q): Question => {
    if (q.status === 'answered' && q.answer === undefined && !isSettled(items, q.decisionKey)) {
      return { ...q, status: 'open' };
    }
    return q;
  });
  return {
    ...project,
    items,
    questions,
    history: project.history.filter((change) => {
      const source = project.sources.find((s) => s.id === change.evidence.sourceId);
      return source !== undefined && findAll(source.text, change.evidence.quote).length > 0;
    }),
  };
}
