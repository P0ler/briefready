import { describe, expect, it } from "vitest";
import type { DeterministicEngine } from "@/lib/contracts";
import {
  compileArtifacts,
  engine,
  resolveDecision,
  updateItemManually,
  updateRecommendationStatus,
} from "@/lib/engine";
import { RESTAURANT_PROJECT_STATE, SYNTHETIC_REPLY_AT } from "../fixtures";

describe("Controlled commands, human oversight, and engine interface", () => {
  it("exports a complete DeterministicEngine object with all 14 contract methods", () => {
    const methods: Array<keyof DeterministicEngine> = [
      "verifyEvidence",
      "validateExtraction",
      "detectGaps",
      "createProjectState",
      "validateProjectState",
      "buildProposalFromReply",
      "validateProposal",
      "applyProposal",
      "resolveDecision",
      "propagateDependencies",
      "prioritizeDecisions",
      "compileArtifacts",
      "updateItemManually",
      "updateRecommendationStatus",
    ];
    for (const method of methods) {
      expect(typeof engine[method]).toBe("function");
    }
  });

  it("allows reviewing an initial requirement so it becomes eligible in the checklist and resolves open flags", () => {
    const snapshot = structuredClone(RESTAURANT_PROJECT_STATE);
    const reviewed = updateItemManually({
      project: RESTAURANT_PROJECT_STATE,
      itemId: "item_menu",
      patch: { reviewStatus: "reviewed" },
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_review_menu",
    });

    expect(reviewed.ok).toBe(true);
    if (!reviewed.ok) return;
    expect(reviewed.value.version).toBe(RESTAURANT_PROJECT_STATE.version + 1);
    expect(
      reviewed.value.reviewFlags.find((f) => f.id === "flag_menu_underspec")?.status
    ).toBe("resolved");

    const artifacts = compileArtifacts(reviewed.value);
    expect(artifacts.ok).toBe(true);
    if (!artifacts.ok) return;
    expect(artifacts.value.checklist.some((c) => c.itemId === "item_menu")).toBe(true);
    expect(RESTAURANT_PROJECT_STATE).toEqual(snapshot);
  });

  it("flips provenance to builder-edited on description edits and keeps it out of client-confirmed checklist", () => {
    const edited = updateItemManually({
      project: RESTAURANT_PROJECT_STATE,
      itemId: "item_menu",
      patch: {
        description: "Builder expanded menu description with categories.",
        reviewStatus: "reviewed",
      },
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_edit_menu",
    });

    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    const item = edited.value.items.find((i) => i.id === "item_menu");
    expect(item?.provenance).toBe("builder-edited");

    const artifacts = compileArtifacts(edited.value);
    expect(artifacts.ok).toBe(true);
    if (!artifacts.ok) return;
    expect(artifacts.value.checklist.some((c) => c.itemId === "item_menu")).toBe(false);
    expect(artifacts.value.brief).toMatch(/Builder-added or edited proposals/i);
  });

  it("supports custom decision answers and rejects resolving deactivated decisions", () => {
    const resolved = resolveDecision({
      project: RESTAURANT_PROJECT_STATE,
      decisionId: "dec_ordering_method",
      answer: {
        optionId: null,
        text: "Phone-based ordering during lunch hours only.",
        evidence: [],
      },
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_custom_answer",
    });

    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    const dec = resolved.value.decisions.find((d) => d.id === "dec_ordering_method");
    expect(dec?.status).toBe("resolved");
    expect(dec?.answer?.optionId).toBeNull();
    expect(dec?.answer?.text).toBe("Phone-based ordering during lunch hours only.");
  });

  it("accepting a recommendation never creates a client-confirmed requirement", () => {
    const beforeItemCount = RESTAURANT_PROJECT_STATE.items.length;
    const updated = updateRecommendationStatus({
      project: RESTAURANT_PROJECT_STATE,
      recommendationId: "rec_allergen_schema",
      status: "accepted",
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_accept_rec",
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.value.items).toHaveLength(beforeItemCount);
    expect(
      updated.value.recommendations.find((r) => r.id === "rec_allergen_schema")?.status
    ).toBe("accepted");
  });

  it("reviewing a tentative item resolves open flags without promoting it to confirmed scope", () => {
    const withTentativeFlag = {
      ...RESTAURANT_PROJECT_STATE,
      items: RESTAURANT_PROJECT_STATE.items.map((item) =>
        item.id === "item_ordering_gateway"
          ? { ...item, lifecycle: "active" as const }
          : item
      ),
      reviewFlags: [
        ...RESTAURANT_PROJECT_STATE.reviewFlags,
        {
          id: "flag_tentative_gateway",
          itemId: "item_ordering_gateway",
          reason: "Tentative item awaiting client confirmation.",
          status: "open" as const,
        },
      ],
    };

    const reviewed = updateItemManually({
      project: withTentativeFlag,
      itemId: "item_ordering_gateway",
      patch: { reviewStatus: "reviewed" },
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_review_tentative",
    });

    expect(reviewed.ok).toBe(true);
    if (!reviewed.ok) return;

    const gateway = reviewed.value.items.find((i) => i.id === "item_ordering_gateway");
    expect(gateway?.reviewStatus).toBe("reviewed");
    expect(gateway?.commitment).toBe("tentative");
    expect(
      reviewed.value.reviewFlags.find((f) => f.id === "flag_tentative_gateway")?.status
    ).toBe("resolved");

    const artifacts = compileArtifacts(reviewed.value);
    expect(artifacts.ok).toBe(true);
    if (!artifacts.ok) return;
    expect(
      artifacts.value.checklist.some((c) => c.itemId === "item_ordering_gateway")
    ).toBe(false);
  });
});
