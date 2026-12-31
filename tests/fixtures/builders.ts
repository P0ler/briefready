import type { EngineResult, ExtractionDraft, ProjectState, ReplyDraft, Source } from '@/lib/contracts';
import { createProjectState } from '@/lib/engine';

/** Synthetic data only. */
export const NOW = '2026-12-31T06:00:00.000Z';

export const source = (text: string, id = 's1', kind: Source['kind'] = 'initial'): Source => ({ id, kind, text, createdAt: NOW });
export const replySource = (text: string, id = 'r1') => source(text, id, 'reply');

type ItemCandidate = ExtractionDraft['items'][number];
type DecisionCandidate = ExtractionDraft['decisions'][number];
export const item = (tempId: string, quote: string, over: Partial<ItemCandidate> = {}): ItemCandidate => ({
  tempId, title: quote || tempId, description: '', commitment: 'confirmed', specStatus: 'actionable', evidenceQuotes: quote ? [quote] : [], linkedDecisionTempIds: [], ...over,
});
export const question = (tempId: string, over: Partial<DecisionCandidate> = {}): DecisionCandidate => ({
  tempId, title: tempId, question: `${tempId}?`, linkedItemTempIds: [], evidenceQuotes: [], origin: 'missing', impact: 'detail', options: [], ...over,
});
export const draft = (over: Partial<ExtractionDraft> = {}): ExtractionDraft => ({ projectTitle: 'Test', items: [], decisions: [], dependencies: [], recommendations: [], ...over });
export const reply = (over: Partial<ReplyDraft> = {}): ReplyDraft => ({
  summary: 'Reply', newItems: [], itemUpdates: [], decisionResolutions: [], newDecisions: [], newRecommendations: [], ...over,
});

export function unwrap<T>(result: EngineResult<T>): T {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.value;
}
export const freeze = <T>(value: T): T => {
  if (value && typeof value === 'object') Object.values(value).forEach(freeze);
  return Object.freeze(value);
};
export const build = (text: string, over: Partial<ExtractionDraft>): ProjectState =>
  freeze(unwrap(createProjectState({ projectId: 'p1', source: source(text), draft: draft(over), now: NOW })));

/** A small website project: a menu, a budget, a hedged blog and a WhatsApp point. */
export const sample = () =>
  build('We need a menu page. Budget is INR 20,000. Maybe a blog.', {
    items: [
      item('menu', 'a menu page'),
      item('budget', 'Budget is INR 20,000', { linkedDecisionTempIds: ['website.budget'] }),
      item('blog', 'a blog'),
    ],
    recommendations: [{ title: 'Alt text', description: 'Describe the photos', category: 'best-practice' }],
  });
