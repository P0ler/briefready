import type { ExtractionDraft, ProjectState, Source } from '@/lib/contracts';
import { createProjectState } from '@/lib/engine';
import { exampleDraft, exampleReplyText, exampleText } from '@/features/workspace/example';

// Development fixtures only. Never shown as live AI output.
export const NOW = '2026-12-31T10:00:00.000Z';
export const source = (text = exampleText, id = 's1', kind: Source['kind'] = 'initial'): Source => ({ id, kind, text, createdAt: NOW });
export const replySource = (text = exampleReplyText) => source(text, 'r1', 'reply');
export const requirement = (over: Partial<ExtractionDraft['requirements'][number]> = {}) => ({
  title: 'Point', description: '', commitment: 'confirmed' as const, quote: null, decisionKey: null, optionLabel: null, ...over,
});
export const draft = (over: Partial<ExtractionDraft> = {}): ExtractionDraft => ({ ...exampleDraft, ...over });
export const build = (text: string, requirements: ExtractionDraft['requirements'], projectType: ExtractionDraft['projectType'] = 'website'): ProjectState =>
  createProjectState({ projectId: 'p1', source: source(text), draft: draft({ projectType, requirements, recommendations: [] }), now: NOW });
export const restaurant = () => createProjectState({ projectId: 'p1', source: source(), draft: exampleDraft, now: NOW });
export function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
