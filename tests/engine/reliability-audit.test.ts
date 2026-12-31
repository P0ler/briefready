import { describe, expect, it } from "vitest";
import type { Source } from "@/lib/contracts";
import {
  applyProposal,
  buildProposalFromReply,
  compileArtifacts,
  updateItemManually,
} from "@/lib/engine";
import {
  RESTAURANT_PROJECT_STATE,
  RESTAURANT_REPLY_SOURCE,
  SYNTHETIC_REPLY_AT,
} from "../fixtures";

describe("E5.4A diagnostic: engine reliability & edge cases", () => {
  it("DEFECT PROBE: client reply item update should preserve client-quoted provenance instead of flipping to builder-edited", () => {
    const replyText = "We can update the menu to online menu with seasonal photos.";
    const replySource: Source = {
      id: "src_reply_menu_update",
      kind: "reply",
      text: replyText,
      createdAt: SYNTHETIC_REPLY_AT,
    };

    const built = buildProposalFromReply({
      project: RESTAURANT_PROJECT_STATE,
      source: replySource,
      replyDraft: {
        summary: "Updated online menu description",
        newItems: [],
        itemUpdates: [
          {
            targetItemId: "item_menu",
            title: "Online menu with seasonal photos",
            evidenceQuotes: ["update the menu to online menu with seasonal photos"],
          },
        ],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_menu_upd",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const applied = applyProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: built.value,
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_menu_upd",
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const updatedItem = applied.value.items.find((i) => i.id === "item_menu");
    // Expected: provenance stays "client-quoted" because this came from a verified client reply, NOT a manual builder edit.
    expect(updatedItem?.provenance).toBe("client-quoted");
  });

  it("DEFECT PROBE: uncertain supersede_item reply should emit a review flag warning", () => {
    const uncertainDropSource: Source = {
      id: "src_reply_maybe_drop",
      kind: "reply",
      text: "Maybe we should drop the table booking form later, not sure yet.",
      createdAt: SYNTHETIC_REPLY_AT,
    };

    const built = buildProposalFromReply({
      project: RESTAURANT_PROJECT_STATE,
      source: uncertainDropSource,
      replyDraft: {
        summary: "Maybe drop booking",
        newItems: [],
        itemUpdates: [
          {
            targetItemId: "item_booking",
            supersede: true,
            evidenceQuotes: ["Maybe we should drop the table booking form later"],
          },
        ],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_maybe_drop",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    // Expected: an open ReviewFlag exists for the uncertain withdrawal proposal.
    expect(
      built.value.reviewFlags.some((f) => f.itemId === "item_booking")
    ).toBe(true);
  });

  it("verifies updateItemManually + compileArtifacts keep builder-edited wording out of client checklist", () => {
    const reviewed = updateItemManually({
      project: RESTAURANT_PROJECT_STATE,
      itemId: "item_menu",
      patch: { reviewStatus: "reviewed" },
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_check_1",
    });
    expect(reviewed.ok).toBe(true);
    if (!reviewed.ok) return;

    const edited = updateItemManually({
      project: reviewed.value,
      itemId: "item_menu",
      patch: { description: "Rewritten by freelancer." },
      now: "2026-12-31T08:00:00.000Z",
      revisionId: "rev_check_2",
    });
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;

    const compiled = compileArtifacts(edited.value);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.value.checklist.some((c) => c.itemId === "item_menu")).toBe(false);
    expect(compiled.value.brief).toMatch(/Builder-added or edited proposals/i);
  });

  it("DEFECT PROBE: buildProposalFromReply drops contextual warnings on add_item when source text has unrelated negation?", () => {
    const built = buildProposalFromReply({
      project: RESTAURANT_PROJECT_STATE,
      source: RESTAURANT_REPLY_SOURCE,
      replyDraft: {
        summary: "Add Instagram gallery",
        newItems: [
          {
            tempId: "ig",
            title: "Instagram gallery",
            description: "",
            commitment: "confirmed",
            specStatus: "under-specified",
            evidenceQuotes: ["add an Instagram gallery section"],
            linkedDecisionTempIds: [],
          },
        ],
        itemUpdates: [],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_ig_check",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.value.changes).toHaveLength(1);
    expect(built.value.reviewFlags).toHaveLength(0);
  });
});

describe("E5.4B regression: provenance & uncertain withdrawals", () => {
  it("allows reviewed client-reply revision into agreed checklist with preserved history", () => {
    const replySource: Source = {
      id: "src_rev_client",
      kind: "reply",
      text: "Update the menu to include seasonal chef specials.",
      createdAt: SYNTHETIC_REPLY_AT,
    };

    const built = buildProposalFromReply({
      project: RESTAURANT_PROJECT_STATE,
      source: replySource,
      replyDraft: {
        summary: "Client revised menu item",
        newItems: [],
        itemUpdates: [
          {
            targetItemId: "item_menu",
            title: "Online menu with seasonal chef specials",
            evidenceQuotes: ["Update the menu to include seasonal chef specials"],
          },
        ],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_client_rev",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const applied = applyProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: built.value,
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_client_rev",
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const revised = applied.value.items.find((i) => i.id === "item_menu")!;
    expect(revised.provenance).toBe("client-quoted");
    expect(revised.reviewStatus).toBe("pending");

    // Still excluded from checklist before review
    const beforeReview = compileArtifacts(applied.value);
    expect(beforeReview.ok).toBe(true);
    if (beforeReview.ok) {
      expect(
        beforeReview.value.checklist.some((c) => c.itemId === "item_menu")
      ).toBe(false);
    }

    // After review, eligible for agreed checklist
    const reviewed = updateItemManually({
      project: applied.value,
      itemId: "item_menu",
      patch: { reviewStatus: "reviewed" },
      now: "2026-12-31T08:00:00.000Z",
      revisionId: "rev_client_rev_ok",
    });
    expect(reviewed.ok).toBe(true);
    if (!reviewed.ok) return;

    const afterReview = compileArtifacts(reviewed.value);
    expect(afterReview.ok).toBe(true);
    if (afterReview.ok) {
      expect(
        afterReview.value.checklist.some((c) => c.itemId === "item_menu")
      ).toBe(true);
    }
  });

  it("holds uncertain or conditional withdrawals open as decisions instead of superseding", () => {
    const condSource: Source = {
      id: "src_cond_drop",
      kind: "reply",
      text: "If it saves time, drop the table booking form.",
      createdAt: SYNTHETIC_REPLY_AT,
    };
    const built = buildProposalFromReply({
      project: RESTAURANT_PROJECT_STATE,
      source: condSource,
      replyDraft: {
        summary: "Conditional drop",
        newItems: [],
        itemUpdates: [
          {
            targetItemId: "item_booking",
            supersede: true,
            evidenceQuotes: ["If it saves time, drop the table booking form"],
          },
        ],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_cond_drop",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    // Must NOT emit supersede_item
    expect(
      built.value.changes.some((c) => c.type === "supersede_item")
    ).toBe(false);
    // Must surface an open decision and review flag
    expect(
      built.value.changes.some((c) => c.type === "add_decision")
    ).toBe(true);
    expect(
      built.value.reviewFlags.some((f) => f.itemId === "item_booking")
    ).toBe(true);
  });

  it("does not allow historical evidence alone to retain client-quoted provenance on applyProposal", () => {
    const replySource: Source = {
      id: "src_no_new_ev",
      kind: "reply",
      text: "Looks good overall.",
      createdAt: SYNTHETIC_REPLY_AT,
    };
    const existingItem = RESTAURANT_PROJECT_STATE.items[0]!;
    const forgedProposal = {
      id: "prop_forged_prov",
      projectId: RESTAURANT_PROJECT_STATE.id,
      baseVersion: RESTAURANT_PROJECT_STATE.version,
      source: replySource,
      changes: [
        {
          type: "update_item" as const,
          itemId: existingItem.id,
          previous: { title: existingItem.title },
          next: {
            title: "Completely rewritten scope wording",
            provenance: "client-quoted" as const,
            evidence: existingItem.evidence,
          },
        },
      ],
      reviewFlags: [],
    };

    const applied = applyProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: forgedProposal,
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_forged_prov",
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    expect(
      applied.value.items.find((i) => i.id === existingItem.id)?.provenance
    ).toBe("builder-edited");
  });
});

describe("E5.4B.1 regression: historical accuracy & uncertain revisions", () => {
  it("preserves exact previous reviewStatus, provenance, title, and evidence in proposal and revision history", () => {
    const reviewedBase = updateItemManually({
      project: RESTAURANT_PROJECT_STATE,
      itemId: "item_menu",
      patch: {
        description: "Builder initial description",
        reviewStatus: "reviewed",
      },
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_base_review",
    });
    expect(reviewedBase.ok).toBe(true);
    if (!reviewedBase.ok) return;

    const beforeItem = reviewedBase.value.items.find((i) => i.id === "item_menu")!;
    expect(beforeItem.reviewStatus).toBe("reviewed");
    expect(beforeItem.provenance).toBe("builder-edited");

    const replySource: Source = {
      id: "src_rev_hist_check",
      kind: "reply",
      text: "Please rename the menu to Weekend Tasting Menu.",
      createdAt: "2026-12-31T08:00:00.000Z",
    };

    const built = buildProposalFromReply({
      project: reviewedBase.value,
      source: replySource,
      replyDraft: {
        summary: "Client renamed menu",
        newItems: [],
        itemUpdates: [
          {
            targetItemId: "item_menu",
            title: "Weekend Tasting Menu",
            evidenceQuotes: ["rename the menu to Weekend Tasting Menu"],
          },
        ],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_hist_check",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const change = built.value.changes[0]!;
    expect(change.type).toBe("update_item");
    if (change.type !== "update_item") return;
    expect(change.previous.provenance).toBe("builder-edited");
    expect(change.previous.reviewStatus).toBe("reviewed");
    expect(change.previous.title).toBe(beforeItem.title);
    expect(change.previous.evidence).toEqual(beforeItem.evidence);
    expect(change.next.provenance).toBe("client-quoted");
    expect(change.next.reviewStatus).toBe("pending");

    const applied = applyProposal({
      project: reviewedBase.value,
      proposal: built.value,
      now: "2026-12-31T08:00:00.000Z",
      revisionId: "rev_hist_apply",
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const revChange = applied.value.revisions.at(-1)!.changes[0]!;
    expect(revChange.type).toBe("update_item");
    if (revChange.type !== "update_item") return;
    expect(revChange.previous.provenance).toBe("builder-edited");
    expect(revChange.previous.reviewStatus).toBe("reviewed");
  });

  it("does not replace or downgrade confirmed budget when reply says maybe increase to INR 25,000", () => {
    const budgetText = "Budget is INR 20,000.";
    const initText = `We need a restaurant website. ${budgetText}`;
    const baseState = {
      ...RESTAURANT_PROJECT_STATE,
      sources: [
        {
          id: "src_budget_init",
          kind: "initial" as const,
          text: initText,
          createdAt: RESTAURANT_PROJECT_STATE.createdAt,
        },
      ],
      items: [
        {
          id: "item_budget",
          title: budgetText,
          description: "",
          provenance: "client-quoted" as const,
          commitment: "confirmed" as const,
          specStatus: "actionable" as const,
          lifecycle: "active" as const,
          reviewStatus: "reviewed" as const,
          evidence: [
            {
              sourceId: "src_budget_init",
              quote: budgetText,
              start: initText.indexOf(budgetText),
              end: initText.indexOf(budgetText) + budgetText.length,
            },
          ],
          linkedDecisionIds: [],
        },
      ],
      decisions: [],
      dependencies: [],
      reviewFlags: [],
      revisions: [],
    };

    const replySource: Source = {
      id: "src_budget_maybe",
      kind: "reply",
      text: "Maybe we could increase the budget to INR 25,000.",
      createdAt: SYNTHETIC_REPLY_AT,
    };

    const built = buildProposalFromReply({
      project: baseState,
      source: replySource,
      replyDraft: {
        summary: "Maybe increase budget",
        newItems: [],
        itemUpdates: [
          {
            targetItemId: "item_budget",
            title: "Budget is INR 25,000.",
            commitment: "tentative",
            evidenceQuotes: ["Maybe we could increase the budget to INR 25,000"],
          },
        ],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_budget_maybe",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    // Must NOT emit update_item displacing confirmed scope
    expect(
      built.value.changes.some((c) => c.type === "update_item")
    ).toBe(false);
    // Must emit an open clarification decision and review flag
    expect(
      built.value.changes.some((c) => c.type === "add_decision")
    ).toBe(true);
    expect(
      built.value.reviewFlags.some((f) => f.itemId === "item_budget")
    ).toBe(true);

    const applied = applyProposal({
      project: baseState,
      proposal: built.value,
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_budget_maybe",
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const budgetItem = applied.value.items.find((i) => i.id === "item_budget")!;
    expect(budgetItem.title).toBe("Budget is INR 20,000.");
    expect(budgetItem.commitment).toBe("confirmed");
    expect(budgetItem.reviewStatus).toBe("reviewed");
  });
});
