import { describe, expect, it } from "vitest";
import type { ChangeProposal, ExtractionDraft, ProjectState, Source } from "@/lib/contracts";
import {
  applyProposal,
  buildProposalFromReply,
  createProjectState,
  removeItem,
  updateRecommendationStatus,
  validateExtraction,
  validateProposal,
} from "@/lib/engine";
import {
  RESTAURANT_INITIAL_SOURCE,
  RESTAURANT_PROJECT_STATE,
  RESTAURANT_REPLY_SOURCE,
  SYNTHETIC_CREATED_AT,
  SYNTHETIC_REPLY_AT,
} from "../fixtures";

describe("E5.5B Priority 1 — proposal validation & ClarifyLoop branches", () => {
  it("applies update_dependency, remove_dependency, update_recommendation, and resolve_review_flag in one proposal", () => {
    const proposal: ChangeProposal = {
      id: "prop_secondary_ops",
      projectId: RESTAURANT_PROJECT_STATE.id,
      baseVersion: RESTAURANT_PROJECT_STATE.version,
      source: RESTAURANT_REPLY_SOURCE,
      changes: [
        {
          type: "update_dependency",
          dependencyId: "dep_online_payment_gateway",
          previous: { condition: { operator: "equals", optionId: "opt_online_pay" } },
          next: { condition: { operator: "equals", optionId: "opt_whatsapp" } },
        },
        {
          type: "update_recommendation",
          recommendationId: "rec_allergen_schema",
          previous: { status: "pending" },
          next: { status: "dismissed" },
        },
        {
          type: "resolve_review_flag",
          flagId: "flag_menu_underspec",
          previousStatus: "open",
          nextStatus: "resolved",
        },
      ],
      reviewFlags: [],
    };

    const validated = validateProposal({ project: RESTAURANT_PROJECT_STATE, proposal });
    expect(validated.ok).toBe(true);

    const applied = applyProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal,
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_secondary_ops",
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    expect(applied.value.dependencies[0]!.condition.optionId).toBe("opt_whatsapp");
    expect(applied.value.recommendations[0]!.status).toBe("dismissed");
    expect(applied.value.reviewFlags[0]!.status).toBe("resolved");
    expect(applied.value.version).toBe(RESTAURANT_PROJECT_STATE.version + 1);

    // Also test remove_dependency
    const removeDep: ChangeProposal = {
      id: "prop_rm_dep",
      projectId: applied.value.id,
      baseVersion: applied.value.version,
      source: {
        id: "src_rm_dep",
        kind: "reply",
        text: "No dependency rule needed.",
        createdAt: "2026-12-31T08:00:00.000Z",
      },
      changes: [
        {
          type: "remove_dependency",
          dependencyId: "dep_online_payment_gateway",
          previous: applied.value.dependencies[0]!,
        },
      ],
      reviewFlags: [],
    };
    const removed = applyProposal({
      project: applied.value,
      proposal: removeDep,
      now: "2026-12-31T08:00:00.000Z",
      revisionId: "rev_rm_dep",
    });
    expect(removed.ok).toBe(true);
    if (removed.ok) expect(removed.value.dependencies).toHaveLength(0);
  });

  it("rejects missing targets and mismatched previous values on secondary proposal operations", () => {
    const base = {
      id: "prop_bad_sec",
      projectId: RESTAURANT_PROJECT_STATE.id,
      baseVersion: RESTAURANT_PROJECT_STATE.version,
      source: RESTAURANT_REPLY_SOURCE,
      reviewFlags: [],
    };

    expect(
      validateProposal({
        project: RESTAURANT_PROJECT_STATE,
        proposal: {
          ...base,
          changes: [
            {
              type: "update_dependency",
              dependencyId: "dep_missing",
              previous: {},
              next: {},
            },
          ],
        },
      }).ok
    ).toBe(false);

    expect(
      validateProposal({
        project: RESTAURANT_PROJECT_STATE,
        proposal: {
          ...base,
          changes: [
            {
              type: "remove_dependency",
              dependencyId: "dep_missing",
              previous: RESTAURANT_PROJECT_STATE.dependencies[0]!,
            },
          ],
        },
      }).ok
    ).toBe(false);

    expect(
      validateProposal({
        project: RESTAURANT_PROJECT_STATE,
        proposal: {
          ...base,
          changes: [
            {
              type: "update_recommendation",
              recommendationId: "rec_allergen_schema",
              previous: { status: "accepted" },
              next: { status: "dismissed" },
            },
          ],
        },
      }).ok
    ).toBe(false);

    expect(
      validateProposal({
        project: RESTAURANT_PROJECT_STATE,
        proposal: {
          ...base,
          changes: [
            {
              type: "resolve_review_flag",
              flagId: "flag_menu_underspec",
              previousStatus: "resolved",
              nextStatus: "resolved",
            },
          ],
        },
      }).ok
    ).toBe(false);

    expect(
      validateProposal({
        project: RESTAURANT_PROJECT_STATE,
        proposal: {
          ...base,
          changes: [
            {
              type: "add_recommendation",
              recommendation: {
                id: "rec_new_bad",
                title: "Bad status",
                description: "Already accepted",
                category: "best-practice",
                status: "accepted",
              },
            },
          ],
        },
      }).ok
    ).toBe(false);

    expect(
      validateProposal({
        project: RESTAURANT_PROJECT_STATE,
        proposal: {
          ...base,
          changes: [
            {
              type: "add_decision",
              decision: {
                id: "dec_bad_status",
                title: "Bad",
                question: "Bad?",
                linkedItemIds: [],
                evidence: [],
                origin: "missing",
                impact: "detail",
                status: "resolved",
                options: [],
                answer: null,
              },
            },
          ],
        },
      }).ok
    ).toBe(false);
  });

  it("handles buildProposalFromReply with newDecisions, missing/superseded targets, and unverified quotes", () => {
    const withSuperseded = removeItem({
      project: RESTAURANT_PROJECT_STATE,
      itemId: "item_booking",
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_sup_booking",
    });
    expect(withSuperseded.ok).toBe(true);
    if (!withSuperseded.ok) return;

    const replySource: Source = {
      id: "src_edge_reply",
      kind: "reply",
      text: "We need delivery zones configured and maybe catering later.",
      createdAt: "2026-12-31T08:00:00.000Z",
    };

    const built = buildProposalFromReply({
      project: withSuperseded.value,
      source: replySource,
      replyDraft: {
        summary: "Mixed edge cases",
        newItems: [
          {
            tempId: "bad_new",
            title: "Ghost feature",
            description: "",
            commitment: "confirmed",
            specStatus: "actionable",
            evidenceQuotes: ["never mentioned in reply"],
            linkedDecisionTempIds: [],
          },
          {
            tempId: "good_new",
            title: "Delivery zones",
            description: "",
            commitment: "confirmed",
            specStatus: "under-specified",
            evidenceQuotes: ["delivery zones configured"],
            linkedDecisionTempIds: [],
          },
        ],
        itemUpdates: [
          { targetItemId: "item_nonexistent", title: "X", evidenceQuotes: ["delivery zones configured"] },
          { targetItemId: "item_booking", title: "Y", evidenceQuotes: ["delivery zones configured"] },
          { targetItemId: "item_menu", title: "Z", evidenceQuotes: ["fake menu quote"] },
        ],
        decisionResolutions: [
          { targetDecisionId: "dec_missing", selectedOptionId: null, customAnswerText: "x", evidenceQuotes: ["delivery zones configured"] },
          { targetDecisionId: "dec_ordering_method", selectedOptionId: "opt_bad", customAnswerText: null, evidenceQuotes: ["delivery zones configured"] },
          { targetDecisionId: "dec_ordering_method", selectedOptionId: null, customAnswerText: "x", evidenceQuotes: ["not in reply"] },
        ],
        newDecisions: [
          {
            tempId: "dec_zones",
            title: "Delivery radius",
            question: "Which delivery radius should apply?",
            linkedItemTempIds: ["good_new"],
            evidenceQuotes: ["delivery zones configured"],
            origin: "missing",
            impact: "effort-shaping",
            options: [{ tempId: "opt_5km", label: "5 km" }],
          },
        ],
        newRecommendations: [],
      },
      proposalId: "prop_edges",
    });

    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.value.changes.some((c) => c.type === "add_item" && c.item.title === "Delivery zones")).toBe(true);
    expect(built.value.changes.some((c) => c.type === "add_decision" && c.decision.title === "Delivery radius")).toBe(true);
    expect(built.value.reviewFlags.length).toBeGreaterThanOrEqual(5);
  });
});

describe("E5.5B Priority 2 & 3 — state construction, transactions, and extraction", () => {
  it("rejects invalid projectId, invalid timestamp, duplicate revisionId, and invalid schemas", () => {
    const emptyDraft: ExtractionDraft = {
      projectTitle: "Empty",
      items: [],
      decisions: [],
      dependencies: [],
      recommendations: [],
    };
    expect(
      createProjectState({
        projectId: "   ",
        source: RESTAURANT_INITIAL_SOURCE,
        draft: emptyDraft,
        now: SYNTHETIC_CREATED_AT,
      }).ok
    ).toBe(false);

    expect(
      createProjectState({
        projectId: "p1",
        source: RESTAURANT_INITIAL_SOURCE,
        draft: emptyDraft,
        now: "not-a-timestamp",
      }).ok
    ).toBe(false);

    // Duplicate revisionId
    const dupRev = updateRecommendationStatus({
      project: RESTAURANT_PROJECT_STATE,
      recommendationId: "rec_allergen_schema",
      status: "accepted",
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_1",
    });
    expect(dupRev.ok).toBe(false);
    if (!dupRev.ok) expect(dupRev.error.code).toBe("DUPLICATE_ID");

    // Invalid timestamp on transaction
    const badNow = updateRecommendationStatus({
      project: RESTAURANT_PROJECT_STATE,
      recommendationId: "rec_allergen_schema",
      status: "accepted",
      now: "bad-date",
      revisionId: "rev_bad_date",
    });
    expect(badNow.ok).toBe(false);
    if (!badNow.ok) expect(badNow.error.code).toBe("INVALID_SCHEMA");

    // Malformed extraction schema & source
    expect(
      validateExtraction(
        { ...RESTAURANT_INITIAL_SOURCE, text: "" } as Source,
        emptyDraft
      ).ok
    ).toBe(false);
    expect(
      validateExtraction(
        RESTAURANT_INITIAL_SOURCE,
        { projectTitle: "" } as unknown as ExtractionDraft
      ).ok
    ).toBe(false);
  });

  it("quarantines duplicate decisions, empty-title items/recs, and dangling dependencies in validateExtraction", () => {
    const draft: ExtractionDraft = {
      projectTitle: "Quarantine Test",
      items: [
        {
          tempId: "i_empty",
          title: "   ",
          description: "",
          commitment: "confirmed",
          specStatus: "actionable",
          evidenceQuotes: ["an online menu with prices and photos"],
          linkedDecisionTempIds: [],
        },
        {
          tempId: "i_valid",
          title: "Menu",
          description: "Valid",
          commitment: "confirmed",
          specStatus: "under-specified",
          evidenceQuotes: [
            "an online menu with prices and photos",
            "fabricated extra quote",
          ],
          linkedDecisionTempIds: [],
        },
      ],
      decisions: [
        {
          tempId: "d_dup",
          title: "First",
          question: "First?",
          linkedItemTempIds: ["i_valid"],
          evidenceQuotes: ["missing quote"],
          origin: "missing",
          impact: "detail",
          options: [{ tempId: "o1", label: "A" }],
        },
        {
          tempId: "d_dup",
          title: "Second duplicate",
          question: "Second?",
          linkedItemTempIds: [],
          evidenceQuotes: [],
          origin: "missing",
          impact: "detail",
          options: [],
        },
        {
          tempId: "d_empty",
          title: " ",
          question: " ",
          linkedItemTempIds: [],
          evidenceQuotes: [],
          origin: "missing",
          impact: "detail",
          options: [],
        },
      ],
      dependencies: [
        {
          triggerDecisionTempId: "d_missing",
          condition: { operator: "equals", optionTempId: "o1" },
          effects: [{ targetType: "item", targetTempId: "i_valid", action: "activate" }],
        },
        {
          triggerDecisionTempId: "d_dup",
          condition: { operator: "equals", optionTempId: "o1" },
          effects: [{ targetType: "item", targetTempId: "i_nonexistent", action: "activate" }],
        },
      ],
      recommendations: [
        { title: "   ", description: "bad", category: "best-practice" },
        { title: "Good rec", description: "Valid desc", category: "best-practice" },
      ],
    };

    const result = validateExtraction(RESTAURANT_INITIAL_SOURCE, draft);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.draft.items).toHaveLength(1);
    expect(result.value.draft.decisions).toHaveLength(1);
    expect(result.value.draft.dependencies).toHaveLength(0);
    expect(result.value.draft.recommendations).toHaveLength(1);
    expect(result.value.reviewFlags.length).toBeGreaterThanOrEqual(6);
  });
});
