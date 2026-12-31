import type { Impact, ProjectType } from '@/lib/contracts';

export type ChecklistDecision = { key: string; label: string; question: string; options: string[]; impact: Impact; active: boolean };
export type Rule = { when: { key: string; answer: string }; off?: string[]; on?: string[]; reopen?: string[] };
export type Checklist = { type: ProjectType; decisions: ChecklistDecision[]; rules: Rule[] };
