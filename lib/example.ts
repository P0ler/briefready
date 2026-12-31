import type { AiChanges, AiProposal, ProjectType } from '@/lib/schema';

/** Made-up messages and saved answers, so the app can be tried without an AI key. Always labelled on screen. */
export const exampleType: ProjectType = 'website';
export const exampleText =
  "Hi! I need a modern website for my restaurant. Customers should be able to order food. Budget is INR 20,000. We don't need online payments for now. Maybe we'll add table booking later. Need it before Diwali.";
export const exampleReplyText =
  'WhatsApp is enough for orders. We can stretch the budget to INR 25,000. Please also add a photo gallery.';

export const exampleProposal: AiProposal = {
  isProjectRequest: true,
  points: [
    { category: 'confirmed', text: 'A website for the restaurant', quote: 'website for my restaurant' },
    { category: 'confirmed', text: 'Customers can order food', quote: 'Customers should be able to order food' },
    { category: 'confirmed', text: 'Budget is INR 20,000', quote: 'Budget is INR 20,000', decisionKey: 'budget' },
    { category: 'unclear', text: 'What "modern" should look like', quote: 'modern' },
    { category: 'excluded', text: 'No online payments for now', quote: "We don't need online payments for now" },
    { category: 'confirmed', text: 'Table booking', quote: "Maybe we'll add table booking later" },
    { category: 'unclear', text: 'Exact launch date', quote: 'before Diwali' },
    { category: 'suggested', text: 'Make the site work well on phones', quote: null },
  ],
  extraDecisions: [],
};

/** itemId is resolved against the current project by matching the text. */
export const exampleChanges: (AiChanges['changes'][number] & { match?: string })[] = [
  { op: 'add', category: 'confirmed', text: 'Orders are taken on WhatsApp', quote: 'WhatsApp is enough for orders', decisionKey: 'order_method', answer: 'WhatsApp' },
  { op: 'revise', match: 'Budget', category: 'confirmed', text: 'Budget can stretch to INR 25,000', quote: 'stretch the budget to INR 25,000' },
  { op: 'add', category: 'confirmed', text: 'A photo gallery', quote: 'add a photo gallery' },
];
