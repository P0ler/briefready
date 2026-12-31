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
    point('order', 'Customers can order food', 'confirmed', 'Customers should be able to order food', 'dec_order'),
    point('budget', 'Budget is INR 20,000', 'confirmed', 'Budget is INR 20,000'),
    point('modern', 'What "modern" should look like', 'tentative', 'modern'),
    point('payments', 'No online payments for now', 'excluded', "We don't need online payments for now"),
    point('booking', 'Table booking', 'confirmed', "Maybe we'll add table booking later"),
    point('diwali', 'Launch before Diwali, exact date open', 'tentative', 'before Diwali', 'dec_date'),
  ],
  decisions: [
    {
      tempId: 'dec_order', title: 'Ordering method', question: 'How will customers place their orders?', linkedItemTempIds: ['order'],
      evidenceQuotes: ['Customers should be able to order food'], origin: 'missing', impact: 'quote-blocking',
      options: [{ tempId: 'wa', label: 'WhatsApp' }, { tempId: 'cart', label: 'Online cart' }, { tempId: 'phone', label: 'Phone call' }],
    },
    {
      tempId: 'dec_date', title: 'Launch date', question: 'Which date do you need the website by?', linkedItemTempIds: ['diwali'],
      evidenceQuotes: ['before Diwali'], origin: 'ambiguity', impact: 'effort-shaping', options: [],
    },
  ],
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
  const whatsapp = order?.options.find((o) => o.label === 'WhatsApp');
  return {
    summary: 'Orders on WhatsApp, a higher budget and a photo gallery',
    newItems: [point('gallery', 'A photo gallery', 'confirmed', 'add a photo gallery')],
    itemUpdates: budget
      ? [{ targetItemId: budget.id, title: 'Budget can stretch to INR 25,000', evidenceQuotes: ['stretch the budget to INR 25,000'] }]
      : [],
    decisionResolutions: order
      ? [{ targetDecisionId: order.id, selectedOptionId: whatsapp?.id ?? null, customAnswerText: null, evidenceQuotes: ['WhatsApp is enough for orders'] }]
      : [],
    newDecisions: [],
    newRecommendations: [],
  };
}
