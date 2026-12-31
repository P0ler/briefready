import type { ExtractionDraft, ProjectState, ReplyDraft, Source } from '@/lib/contracts';
import { createProjectState } from '@/lib/engine';

// Made-up messages with saved answers, so the app can be tried without AI. Always labelled on screen.
export const EXAMPLE_ID = 'example-request';
const NOW = '2026-12-31T00:00:00.000Z';

export const exampleText =
  "Hi! I need a modern website for my restaurant. Customers should be able to order food. Budget is INR 20,000. We don't need online payments for now. Maybe we'll add table booking later. Need it before Diwali.";
export const exampleReplyText = 'WhatsApp is enough for orders. We can stretch the budget to INR 25,000. Please also add a photo gallery.';

const point = (title: string, commitment: 'confirmed' | 'tentative' | 'excluded', quote: string, decisionKey: string | null = null) => ({
  title, description: '', commitment, quote, decisionKey, optionLabel: null,
});

export const exampleDraft: ExtractionDraft = {
  isProjectRequest: true,
  projectType: 'website',
  requirements: [
    point('A website for the restaurant', 'confirmed', 'website for my restaurant'),
    point('Customers can order food', 'confirmed', 'Customers should be able to order food'),
    point('Budget is INR 20,000', 'confirmed', 'Budget is INR 20,000', 'budget'),
    point('What "modern" should look like', 'tentative', 'modern'),
    point('No online payments for now', 'excluded', "We don't need online payments for now", 'checkout'),
    point('Table booking', 'confirmed', "Maybe we'll add table booking later"),
    point('Launch before Diwali, exact date open', 'tentative', 'before Diwali', 'deadline'),
  ],
  questions: [],
  recommendations: [{ title: 'Make the site work well on phones', description: '', category: 'best-practice' }],
};

export const exampleState = (): ProjectState =>
  createProjectState({
    projectId: 'example',
    source: { id: EXAMPLE_ID, kind: 'initial', text: exampleText, createdAt: NOW },
    draft: exampleDraft,
    now: NOW,
  });

export const exampleReplySource = (now: string): Source => ({ id: 'example-reply', kind: 'reply', text: exampleReplyText, createdAt: now });

/** Targets are matched by title, since item IDs come from the engine. */
export function exampleReplyDraft(state: ProjectState): ReplyDraft {
  const budget = state.items.find((i) => i.lifecycle === 'active' && i.title.startsWith('Budget'));
  const change = (title: string, quote: string, decisionId: string | null, optionLabel: string | null = null) => ({
    op: 'add' as const, itemId: null, decisionId, title, description: '', commitment: 'confirmed' as const, quote, optionLabel,
  });
  return {
    changes: [
      change('Orders are taken on WhatsApp', 'WhatsApp is enough for orders', 'd-order_method', 'WhatsApp'),
      { ...change('Budget can stretch to INR 25,000', 'stretch the budget to INR 25,000', 'd-budget'), op: budget ? 'revise' : 'add', itemId: budget?.id ?? null },
      change('A photo gallery', 'add a photo gallery', null),
    ],
  };
}
