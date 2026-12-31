import type { ExtractionDraft, ProjectState, ReplyDraft, Source } from '@/lib/contracts';
import { createProjectState } from '@/lib/engine';

// Made-up messages with saved answers, so the app can be tried without AI. Always labelled on screen.
export const EXAMPLE_ID = 'example-request';
const NOW = '2026-12-31T00:00:00.000Z';

export const exampleText =
  "Hi! I need a modern website for my restaurant. Customers should be able to order food. Budget is INR 20,000. We don't need online payments for now. Maybe we'll add table booking later. Need it before Diwali.";
export const exampleReplyText = 'WhatsApp is enough for orders. We can stretch the budget to INR 25,000. Please also add a photo gallery.';

/** `question` is the checklist question this point answers or belongs to. */
const point = (tempId: string, title: string, commitment: 'confirmed' | 'tentative' | 'excluded', quote: string, question?: string) => ({
  tempId, title, description: '', commitment, specStatus: 'actionable' as const, evidenceQuotes: [quote], linkedDecisionTempIds: question ? [question] : [],
});

export const exampleDraft: ExtractionDraft = {
  projectTitle: 'Restaurant website',
  items: [
    point('site', 'A website for the restaurant', 'confirmed', 'website for my restaurant'),
    point('order', 'Customers can order food', 'confirmed', 'Customers should be able to order food'),
    point('budget', 'Budget is INR 20,000', 'confirmed', 'Budget is INR 20,000', 'website.budget'),
    point('modern', 'What "modern" should look like', 'tentative', 'modern'),
    point('payments', 'No online payments for now', 'excluded', "We don't need online payments for now", 'website.checkout'),
    point('booking', 'Table booking', 'confirmed', "Maybe we'll add table booking later"),
    point('diwali', 'Launch before Diwali, exact date open', 'tentative', 'before Diwali', 'website.deadline'),
  ],
  decisions: [],
  dependencies: [],
  recommendations: [{ title: 'Make the site work well on phones', description: 'Many visitors will open it on a phone.', category: 'best-practice' }],
};

export function exampleState(): ProjectState {
  const made = createProjectState({
    projectId: 'example',
    source: { id: EXAMPLE_ID, kind: 'initial', text: exampleText, createdAt: NOW },
    draft: exampleDraft,
    now: NOW,
  });
  if (!made.ok) throw new Error(made.error.message);
  return made.value;
}

export const exampleReplySource = (now: string): Source => ({ id: 'example-reply', kind: 'reply', text: exampleReplyText, createdAt: now });

/** Targets are matched by title, since IDs come from the engine. */
export function exampleReplyDraft(state: ProjectState): ReplyDraft {
  const budget = state.items.find((i) => i.lifecycle === 'active' && i.title.startsWith('Budget'));
  const order = state.decisions.find((d) => d.title === 'Ordering method');
  const newBudget = { title: 'Budget can stretch to INR 25,000', commitment: 'confirmed' as const, evidenceQuotes: ['stretch the budget to INR 25,000'] };
  return {
    summary: 'Orders on WhatsApp, a higher budget and a photo gallery',
    newItems: [
      point('whatsapp', 'Orders are taken on WhatsApp', 'confirmed', 'WhatsApp is enough for orders', order?.id),
      point('gallery', 'A photo gallery', 'confirmed', 'add a photo gallery'),
      ...(budget ? [] : [{ ...point('budget', '', 'confirmed', '', 'website.budget'), ...newBudget }]),
    ],
    itemUpdates: budget ? [{ targetItemId: budget.id, supersede: true, ...newBudget }] : [],
    decisionResolutions: [],
    newDecisions: [],
    newRecommendations: [],
  };
}
