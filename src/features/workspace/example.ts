import type {
  ExtractionDraft,
  ProjectState,
  ReplyDraft,
  Source,
} from '@/lib/contracts';
import { createProjectState, updateItemManually } from '@/lib/engine';
import type { ClientRecord, ProjectFolderMeta, WorkspaceMetaStore } from './types';

/**
 * Clearly labelled synthetic example data so BriefReady can be explored without
 * an active AI key. All sample projects go through the real deterministic engine.
 */
export const EXAMPLE_ID = 'example-request';
export const SAMPLE_PROJECT_ID = 'proj-olive-restaurant';
const SAMPLE_NOW = '2026-12-31T10:00:00.000Z';

export const briefSampleText =
  'Build a modern restaurant website with a product catalogue and contact form. I need it ASAP.';

export const briefSampleReplyText =
  'We need the website live by 15 October. We will provide all menu photos and text. Please include Home, Menu, About, and Contact pages, and also add a photo gallery.';

export const briefSampleUncertainReplyText =
  'Maybe also switch the product catalogue to an interactive seasonal menu with allergen filters later.';

/** Original budget-explicit restaurant text retained for backend test compatibility. */
export const exampleText =
  "Hi! I need a modern website for my restaurant. Customers should be able to order food. Budget is INR 20,000. We don't need online payments for now. Maybe we'll add table booking later. Need it before Diwali.";

export const exampleReplyText =
  'WhatsApp is enough for orders. We can stretch the budget to INR 25,000. Please also add a photo gallery.';

export const briefSampleDraft: ExtractionDraft = {
  projectTitle: 'Restaurant website',
  items: [
    {
      tempId: 'item_site',
      title: 'Restaurant website',
      description: 'Core public website for the restaurant.',
      commitment: 'confirmed',
      specStatus: 'actionable',
      evidenceQuotes: ['restaurant website'],
      linkedDecisionTempIds: [],
    },
    {
      tempId: 'item_catalogue',
      title: 'Product catalogue',
      description: 'Structured product catalogue displaying restaurant offerings.',
      commitment: 'confirmed',
      specStatus: 'actionable',
      evidenceQuotes: ['product catalogue'],
      linkedDecisionTempIds: [],
    },
    {
      tempId: 'item_contact',
      title: 'Contact form',
      description: 'Online form enabling visitors to send enquiries.',
      commitment: 'confirmed',
      specStatus: 'actionable',
      evidenceQuotes: ['contact form'],
      linkedDecisionTempIds: [],
    },
    {
      tempId: 'item_style',
      title: 'Design style',
      description:
        '“modern” is subjective and can mean minimalist, editorial, bold colour, or interactive motion. Share 2–3 reference sites before designing.',
      commitment: 'tentative',
      specStatus: 'under-specified',
      evidenceQuotes: ['modern'],
      linkedDecisionTempIds: ['dec_style'],
    },
    {
      tempId: 'item_timeline',
      title: 'Delivery timeline',
      description:
        '“ASAP” does not define a concrete launch date or milestone schedule. Confirm an exact target date before quoting.',
      commitment: 'tentative',
      specStatus: 'under-specified',
      evidenceQuotes: ['ASAP'],
      linkedDecisionTempIds: ['dec_deadline'],
    },
  ],
  decisions: [
    {
      tempId: 'dec_deadline',
      title: 'Delivery date',
      question: 'What is the exact delivery deadline?',
      linkedItemTempIds: ['item_timeline'],
      evidenceQuotes: ['ASAP'],
      origin: 'ambiguity',
      impact: 'quote-blocking',
      options: [
        { tempId: 'opt_2w', label: 'Within 2 weeks' },
        { tempId: 'opt_1m', label: 'Within 1 month' },
        { tempId: 'opt_flex', label: 'Flexible timeline' },
      ],
    },
    {
      tempId: 'dec_content',
      title: 'Content ownership',
      question: 'Who will provide the website copy, text, and photos?',
      linkedItemTempIds: [],
      evidenceQuotes: [],
      origin: 'missing',
      impact: 'quote-blocking',
      options: [
        { tempId: 'opt_client', label: 'Client provides text and images' },
        { tempId: 'opt_builder', label: 'Builder creates content' },
        { tempId: 'opt_shared', label: 'Shared effort' },
      ],
    },
    {
      tempId: 'dec_style',
      title: 'Design preferences',
      question: 'Could you share examples of your preferred design style?',
      linkedItemTempIds: ['item_style'],
      evidenceQuotes: ['modern'],
      origin: 'ambiguity',
      impact: 'effort-shaping',
      options: [
        { tempId: 'opt_min', label: 'Minimalist & clean' },
        { tempId: 'opt_warm', label: 'Warm editorial photography' },
        { tempId: 'opt_bold', label: 'Bold colourful branding' },
      ],
    },
    {
      tempId: 'dec_pages',
      title: 'Required pages',
      question: 'Which pages should the website include?',
      linkedItemTempIds: [],
      evidenceQuotes: [],
      origin: 'missing',
      impact: 'effort-shaping',
      options: [
        { tempId: 'opt_basic', label: 'Home, Menu, Contact' },
        { tempId: 'opt_full', label: 'Home, Menu, About, Gallery, Contact' },
      ],
    },
    {
      tempId: 'dec_criteria',
      title: 'Completion criteria',
      question: 'What criteria should define project completion?',
      linkedItemTempIds: [],
      evidenceQuotes: [],
      origin: 'missing',
      impact: 'effort-shaping',
      options: [
        { tempId: 'opt_live', label: 'Live deployment + responsive check' },
        { tempId: 'opt_signoff', label: 'Written client sign-off on staging' },
      ],
    },
  ],
  dependencies: [],
  recommendations: [
    {
      title: 'Mobile-first menu layout',
      description:
        'Most restaurant visitors browse menus on phones; consider testing tap targets and readability on small screens.',
      category: 'best-practice',
    },
  ],
};

/**
 * Produces the Section 7/8 sample ProjectState using the real deterministic engine.
 * Confirmed items are marked `reviewed` so the built-in sample immediately
 * demonstrates the confirmed-only checklist and compiled brief.
 */
export function briefSampleState(projectId = SAMPLE_PROJECT_ID): ProjectState {
  const created = createProjectState({
    projectId,
    source: {
      id: EXAMPLE_ID,
      kind: 'initial',
      text: briefSampleText,
      createdAt: SAMPLE_NOW,
    },
    draft: briefSampleDraft,
    now: SAMPLE_NOW,
  });
  if (!created.ok) throw new Error(created.error.message);

  let state = created.value;
  let step = 1;
  for (const item of state.items) {
    if (item.commitment === 'confirmed' && item.evidence.length > 0) {
      const reviewed = updateItemManually({
        project: state,
        itemId: item.id,
        patch: { reviewStatus: 'reviewed' },
        now: `2026-12-31T10:00:0${step}.000Z`,
        revisionId: `rev_sample_review_${step}`,
      });
      if (reviewed.ok) state = reviewed.value;
      step++;
    }
  }
  return state;
}

/** Original restaurant draft & state retained for engine diagnostic test compatibility. */
const legacyPoint = (
  tempId: string,
  title: string,
  commitment: 'confirmed' | 'tentative' | 'excluded',
  quote: string,
  question?: string
) => ({
  tempId,
  title,
  description: '',
  commitment,
  specStatus: 'actionable' as const,
  evidenceQuotes: [quote],
  linkedDecisionTempIds: question ? [question] : [],
});

export const exampleDraft: ExtractionDraft = {
  projectTitle: 'Restaurant website',
  items: [
    legacyPoint('site', 'A website for the restaurant', 'confirmed', 'website for my restaurant'),
    legacyPoint('order', 'Customers can order food', 'confirmed', 'Customers should be able to order food', 'dec_order'),
    legacyPoint('budget', 'Budget is INR 20,000', 'confirmed', 'Budget is INR 20,000'),
    legacyPoint('modern', 'What "modern" should look like', 'tentative', 'modern'),
    legacyPoint('payments', 'No online payments for now', 'excluded', "We don't need online payments for now"),
    legacyPoint('booking', 'Table booking', 'confirmed', "Maybe we'll add table booking later"),
    legacyPoint('diwali', 'Launch before Diwali, exact date open', 'tentative', 'before Diwali', 'dec_date'),
  ],
  decisions: [
    {
      tempId: 'dec_order',
      title: 'Ordering method',
      question: 'How will customers place their orders?',
      linkedItemTempIds: ['order'],
      evidenceQuotes: ['Customers should be able to order food'],
      origin: 'missing',
      impact: 'quote-blocking',
      options: [
        { tempId: 'wa', label: 'WhatsApp' },
        { tempId: 'cart', label: 'Online cart' },
        { tempId: 'phone', label: 'Phone call' },
      ],
    },
    {
      tempId: 'dec_date',
      title: 'Launch date',
      question: 'Which date do you need the website by?',
      linkedItemTempIds: ['diwali'],
      evidenceQuotes: ['before Diwali'],
      origin: 'ambiguity',
      impact: 'effort-shaping',
      options: [],
    },
  ],
  dependencies: [],
  recommendations: [
    {
      title: 'Make the site work well on phones',
      description: 'Many visitors will open it on a phone.',
      category: 'best-practice',
    },
  ],
};

export function exampleState(): ProjectState {
  const made = createProjectState({
    projectId: 'example',
    source: { id: EXAMPLE_ID, kind: 'initial', text: exampleText, createdAt: SAMPLE_NOW },
    draft: exampleDraft,
    now: SAMPLE_NOW,
  });
  if (!made.ok) throw new Error(made.error.message);
  return made.value;
}

export const exampleReplySource = (now: string, text = briefSampleReplyText): Source => ({
  id: `example-reply-${Date.now()}`,
  kind: 'reply',
  text,
  createdAt: now,
});

export function briefSampleReplyDraft(
  state: ProjectState,
  text = briefSampleReplyText
): ReplyDraft {
  const deadline = state.decisions.find((d) =>
    /deadline|delivery date/i.test(`${d.title} ${d.question}`)
  );
  const content = state.decisions.find((d) =>
    /content/i.test(`${d.title} ${d.question}`)
  );
  const pages = state.decisions.find((d) =>
    /pages/i.test(`${d.title} ${d.question}`)
  );
  const catalogue = state.items.find(
    (i) => i.lifecycle === 'active' && /catalogue/i.test(i.title)
  );

  if (text.toLowerCase().includes('maybe')) {
    return {
      summary: 'Client tentatively suggested replacing the product catalogue with an interactive seasonal menu',
      newItems: [],
      itemUpdates: catalogue
        ? [
            {
              targetItemId: catalogue.id,
              title: 'Interactive seasonal menu with allergen filters',
              evidenceQuotes: [
                'Maybe also switch the product catalogue to an interactive seasonal menu with allergen filters later',
              ],
            },
          ]
        : [],
      decisionResolutions: [],
      newDecisions: [],
      newRecommendations: [],
    };
  }

  return {
    summary: 'Confirmed 15 October deadline, client-provided content, 4 pages, and added photo gallery',
    newItems: [
      {
        tempId: 'item_gallery',
        title: 'Photo gallery',
        description: 'Photo gallery requested in follow-up reply.',
        commitment: 'confirmed',
        specStatus: 'actionable',
        evidenceQuotes: ['add a photo gallery'],
        linkedDecisionTempIds: [],
      },
    ],
    itemUpdates: [],
    decisionResolutions: [
      ...(deadline
        ? [
            {
              targetDecisionId: deadline.id,
              selectedOptionId: null,
              customAnswerText: 'Live by 15 October',
              evidenceQuotes: ['live by 15 October'],
            },
          ]
        : []),
      ...(content
        ? [
            {
              targetDecisionId: content.id,
              selectedOptionId:
                content.options.find((o) => /client/i.test(o.label))?.id ?? null,
              customAnswerText: null,
              evidenceQuotes: ['We will provide all menu photos and text'],
            },
          ]
        : []),
      ...(pages
        ? [
            {
              targetDecisionId: pages.id,
              selectedOptionId: null,
              customAnswerText: 'Home, Menu, About, and Contact pages',
              evidenceQuotes: ['Home, Menu, About, and Contact pages'],
            },
          ]
        : []),
    ],
    newDecisions: [],
    newRecommendations: [],
  };
}

export const exampleReplyDraft = briefSampleReplyDraft;

/**
 * Default seeded clients & colourful folders matching the approved dashboard
 * reference when browser storage is completely empty.
 */
export function createSeedWorkspaceMeta(): {
  meta: WorkspaceMetaStore;
  seedProjects: ProjectState[];
} {
  const now = SAMPLE_NOW;
  const clients: ClientRecord[] = [
    { id: 'client-olive', name: 'Olive & Co.', createdAt: now },
    { id: 'client-studio-north', name: 'Studio North', createdAt: now },
    { id: 'client-bloom', name: 'Bloom Creative', createdAt: now },
  ];

  const baseMeta = (
    id: string,
    clientId: string,
    name: string,
    color: ProjectFolderMeta['color'],
    draftRequestText = '',
    isSample = false
  ): ProjectFolderMeta => ({
    id,
    clientId,
    name,
    color,
    createdAt: now,
    updatedAt: now,
    draftRequestText,
    analysisOutdated: false,
    isSample,
    completedItemIds: [],
    customQuestions: [],
    questionTextOverrides: {},
    hiddenDecisionIds: [],
    briefDraft: null,
    customBriefSections: [],
  });

  const projects: ProjectFolderMeta[] = [
    baseMeta(
      SAMPLE_PROJECT_ID,
      'client-olive',
      'Restaurant website',
      'cobalt',
      briefSampleText,
      true
    ),
    baseMeta('proj-olive-menu', 'client-olive', 'Menu redesign', 'coral'),
    baseMeta('proj-olive-booking', 'client-olive', 'Booking system', 'amber'),
    baseMeta('proj-north-brand', 'client-studio-north', 'Brand refresh', 'jade'),
    baseMeta('proj-north-site', 'client-studio-north', 'Portfolio rebuild', 'violet'),
    baseMeta('proj-bloom-shop', 'client-bloom', 'Campaign microsite', 'vermilion'),
    baseMeta('proj-bloom-portal', 'client-bloom', 'Client portal', 'cobalt'),
  ];

  return {
    meta: { schemaVersion: 1, clients, projects },
    seedProjects: [briefSampleState(SAMPLE_PROJECT_ID)],
  };
}
