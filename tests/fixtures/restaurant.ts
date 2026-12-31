import type {
  AnalyseResponse,
  ChangeProposal,
  ExtractionDraft,
  ProjectState,
  ReplyResponse,
  Source,
} from "@/lib/contracts";

/**
 * SYNTHETIC FIXTURES ONLY — Spice Garden Restaurant Website scenario.
 * Not connected to production behavior or real client data.
 */

export const SYNTHETIC_CREATED_AT = "2026-12-31T06:00:00.000Z";
export const SYNTHETIC_REPLY_AT = "2026-12-31T07:00:00.000Z";

export const RESTAURANT_INITIAL_TEXT =
  "Hi, we need a website for our restaurant Spice Garden. " +
  "We definitely need an online menu with prices and photos, and a table booking form. " +
  "No loyalty points or mobile app right now. " +
  "We also want food ordering, though we haven't decided yet whether customers will pay online or order via WhatsApp.";

export const RESTAURANT_INITIAL_SOURCE: Source = {
  id: "src_initial_1",
  kind: "initial",
  text: RESTAURANT_INITIAL_TEXT,
  createdAt: SYNTHETIC_CREATED_AT,
};

export const RESTAURANT_EXTRACTION_DRAFT: ExtractionDraft = {
  projectTitle: "Spice Garden Restaurant Website",
  items: [
    {
      tempId: "item_menu",
      title: "Online menu with prices and photos",
      description:
        "Digital restaurant menu displaying dish prices and photos. Categories and update workflow not yet specified.",
      commitment: "confirmed",
      specStatus: "under-specified",
      evidenceQuotes: ["an online menu with prices and photos"],
      linkedDecisionTempIds: [],
    },
    {
      tempId: "item_booking",
      title: "Table booking form",
      description:
        "Web form allowing guests to request table reservations. Required fields and confirmation behavior not specified.",
      commitment: "confirmed",
      specStatus: "under-specified",
      evidenceQuotes: ["a table booking form"],
      linkedDecisionTempIds: [],
    },
    {
      tempId: "item_loyalty_exclusion",
      title: "Loyalty points and mobile app",
      description: "Explicitly excluded from the current project scope.",
      commitment: "excluded",
      specStatus: "actionable",
      evidenceQuotes: ["No loyalty points or mobile app right now"],
      linkedDecisionTempIds: [],
    },
    {
      tempId: "item_ordering_gateway",
      title: "Online payment checkout integration",
      description:
        "Payment gateway integration for food orders, active only if online payment is selected.",
      commitment: "tentative",
      specStatus: "under-specified",
      evidenceQuotes: ["We also want food ordering"],
      linkedDecisionTempIds: ["dec_ordering_method"],
    },
  ],
  decisions: [
    {
      tempId: "dec_ordering_method",
      title: "Food ordering fulfillment and payment method",
      question:
        "Will customers pay online through the website or place food orders via WhatsApp?",
      linkedItemTempIds: ["item_ordering_gateway"],
      evidenceQuotes: ["whether customers will pay online or order via WhatsApp"],
      origin: "ambiguity",
      impact: "quote-blocking",
      options: [
        { tempId: "opt_online_pay", label: "Online payment checkout" },
        { tempId: "opt_whatsapp", label: "WhatsApp ordering" },
      ],
    },
  ],
  dependencies: [
    {
      triggerDecisionTempId: "dec_ordering_method",
      condition: {
        operator: "equals",
        optionTempId: "opt_online_pay",
      },
      effects: [
        {
          targetType: "item",
          targetTempId: "item_ordering_gateway",
          action: "activate",
        },
      ],
    },
  ],
  recommendations: [
    {
      title: "Add allergen labels and structured restaurant metadata",
      description:
        "Include dietary/allergen indicators on menu items and schema.org Restaurant markup for search visibility.",
      category: "best-practice",
    },
  ],
};

export const RESTAURANT_PROJECT_STATE: ProjectState = {
  schemaVersion: 1,
  id: "proj_spice_garden",
  title: "Spice Garden Restaurant Website",
  version: 1,
  createdAt: SYNTHETIC_CREATED_AT,
  updatedAt: SYNTHETIC_CREATED_AT,
  sources: [RESTAURANT_INITIAL_SOURCE],
  items: [
    {
      id: "item_menu",
      title: "Online menu with prices and photos",
      description:
        "Digital restaurant menu displaying dish prices and photos. Categories and update workflow not yet specified.",
      provenance: "client-quoted",
      commitment: "confirmed",
      specStatus: "under-specified",
      lifecycle: "active",
      reviewStatus: "pending",
      evidence: [
        {
          sourceId: "src_initial_1",
          quote: "an online menu with prices and photos",
          start: 74,
          end: 111,
        },
      ],
      linkedDecisionIds: [],
    },
    {
      id: "item_booking",
      title: "Table booking form",
      description:
        "Web form allowing guests to request table reservations. Required fields and confirmation behavior not specified.",
      provenance: "client-quoted",
      commitment: "confirmed",
      specStatus: "under-specified",
      lifecycle: "active",
      reviewStatus: "pending",
      evidence: [
        {
          sourceId: "src_initial_1",
          quote: "a table booking form",
          start: 117,
          end: 137,
        },
      ],
      linkedDecisionIds: [],
    },
    {
      id: "item_loyalty_exclusion",
      title: "Loyalty points and mobile app",
      description: "Explicitly excluded from the current project scope.",
      provenance: "client-quoted",
      commitment: "excluded",
      specStatus: "actionable",
      lifecycle: "active",
      reviewStatus: "reviewed",
      evidence: [
        {
          sourceId: "src_initial_1",
          quote: "No loyalty points or mobile app right now",
          start: 139,
          end: 180,
        },
      ],
      linkedDecisionIds: [],
    },
    {
      id: "item_ordering_gateway",
      title: "Online payment checkout integration",
      description:
        "Payment gateway integration for food orders, active only if online payment is selected.",
      provenance: "client-quoted",
      commitment: "tentative",
      specStatus: "under-specified",
      lifecycle: "inactive",
      reviewStatus: "pending",
      evidence: [
        {
          sourceId: "src_initial_1",
          quote: "We also want food ordering",
          start: 182,
          end: 208,
        },
      ],
      linkedDecisionIds: ["dec_ordering_method"],
    },
  ],
  decisions: [
    {
      id: "dec_ordering_method",
      title: "Food ordering fulfillment and payment method",
      question:
        "Will customers pay online through the website or place food orders via WhatsApp?",
      linkedItemIds: ["item_ordering_gateway"],
      evidence: [
        {
          sourceId: "src_initial_1",
          quote: "whether customers will pay online or order via WhatsApp",
          start: 240,
          end: 295,
        },
      ],
      origin: "ambiguity",
      impact: "quote-blocking",
      status: "open",
      options: [
        { id: "opt_online_pay", label: "Online payment checkout" },
        { id: "opt_whatsapp", label: "WhatsApp ordering" },
      ],
      answer: null,
    },
  ],
  dependencies: [
    {
      id: "dep_online_payment_gateway",
      triggerDecisionId: "dec_ordering_method",
      condition: {
        operator: "equals",
        optionId: "opt_online_pay",
      },
      effects: [
        {
          targetType: "item",
          targetId: "item_ordering_gateway",
          action: "activate",
        },
      ],
    },
  ],
  recommendations: [
    {
      id: "rec_allergen_schema",
      title: "Add allergen labels and structured restaurant metadata",
      description:
        "Include dietary/allergen indicators on menu items and schema.org Restaurant markup for search visibility.",
      category: "best-practice",
      status: "pending",
    },
  ],
  revisions: [
    {
      id: "rev_1",
      sourceId: "src_initial_1",
      createdAt: SYNTHETIC_CREATED_AT,
      summary: "Initial project state created from client brief.",
      changes: [],
    },
  ],
  reviewFlags: [
    {
      id: "flag_menu_underspec",
      itemId: "item_menu",
      reason:
        "Menu categories, dietary indicators, and menu update workflow are not specified.",
      status: "open",
    },
  ],
};

export const RESTAURANT_REPLY_TEXT =
  "Let's go with WhatsApp ordering for now, no online payment. Also please add an Instagram gallery section.";

export const RESTAURANT_REPLY_SOURCE: Source = {
  id: "src_reply_1",
  kind: "reply",
  text: RESTAURANT_REPLY_TEXT,
  createdAt: SYNTHETIC_REPLY_AT,
};

export const RESTAURANT_CHANGE_PROPOSAL: ChangeProposal = {
  id: "prop_reply_1",
  projectId: "proj_spice_garden",
  baseVersion: 1,
  source: RESTAURANT_REPLY_SOURCE,
  changes: [
    {
      type: "resolve_decision",
      decisionId: "dec_ordering_method",
      previousStatus: "open",
      previousAnswer: null,
      nextStatus: "resolved",
      nextAnswer: {
        optionId: "opt_whatsapp",
        text: "WhatsApp ordering selected; no online payment.",
        evidence: [
          {
            sourceId: "src_reply_1",
            quote: "Let's go with WhatsApp ordering for now, no online payment",
            start: 0,
            end: 58,
          },
        ],
      },
    },
    {
      type: "add_item",
      item: {
        id: "item_instagram_gallery",
        title: "Instagram gallery section",
        description:
          "Website section showcasing restaurant photos from Instagram. Feed source and layout not yet specified.",
        provenance: "client-quoted",
        commitment: "confirmed",
        specStatus: "under-specified",
        lifecycle: "active",
        reviewStatus: "pending",
        evidence: [
          {
            sourceId: "src_reply_1",
            quote: "add an Instagram gallery section",
            start: 72,
            end: 104,
          },
        ],
        linkedDecisionIds: [],
      },
    },
  ],
  reviewFlags: [
    {
      id: "flag_instagram_gallery",
      itemId: "item_instagram_gallery",
      reason: "New scope item added from client reply requires builder review.",
      status: "open",
    },
  ],
};

export const RESTAURANT_ANALYSE_SUCCESS_RESPONSE: AnalyseResponse = {
  success: true,
  data: {
    project: RESTAURANT_PROJECT_STATE,
    warnings: [
      "Item 'Online menu with prices and photos' is confirmed but under-specified.",
    ],
  },
};

export const RESTAURANT_REPLY_SUCCESS_RESPONSE: ReplyResponse = {
  success: true,
  data: {
    proposal: RESTAURANT_CHANGE_PROPOSAL,
    warnings: [],
  },
};

export const API_ERROR_RESPONSE_SAMPLE: AnalyseResponse = {
  success: false,
  error: {
    code: "NOT_PROJECT_REQUEST",
    message:
      "The submitted text does not appear to describe a software or web project request.",
    retryable: false,
  },
};
