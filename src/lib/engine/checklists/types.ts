import type { DecisionImpact } from '@/lib/contracts';

export type ProjectType = 'website' | 'design' | 'video';
export type ChecklistDecision = { key: string; label: string; question: string; options: string[]; impact: DecisionImpact; active: boolean };
export type Rule = { when: { key: string; answer: string }; off?: string[]; on?: string[]; reopen?: string[] };
export type Checklist = { type: ProjectType; decisions: ChecklistDecision[]; rules: Rule[] };
