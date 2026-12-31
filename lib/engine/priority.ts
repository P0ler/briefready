import type { Impact, Project, Question } from '../schema';

const RANK: Record<Impact, number> = { blocker: 0, effort: 1, detail: 2 };

/** Blockers first, then effort, then detail. Questions of equal impact keep their order. */
export function orderQuestions(questions: Question[]): Question[] {
  return [...questions].sort((a, b) => RANK[a.impact] - RANK[b.impact]);
}

/** Open questions that block a price quote. */
export function blockers(project: Project): Question[] {
  return project.questions.filter((q) => q.status === 'open' && q.impact === 'blocker');
}
