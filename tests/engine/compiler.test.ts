import { describe, expect, it } from "vitest";
import type { ProjectState } from "@/lib/contracts";
import { compileArtifacts } from "@/lib/engine";
import { RESTAURANT_PROJECT_STATE } from "../fixtures";

describe("compileArtifacts", () => {
  it("excludes tentative, pending-review, inactive, excluded, and builder-edited items from agreed checklist", () => {
    const state: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      items: [
        // Reviewed, confirmed, client-quoted, under-specified -> INCLUDED in checklist with TBC marker
        {
          ...RESTAURANT_PROJECT_STATE.items[0]!,
          reviewStatus: "reviewed",
        },
        // Pending review, confirmed -> NOT in checklist
        RESTAURANT_PROJECT_STATE.items[1]!,
        // Excluded -> ONLY in exclusions, NOT in checklist
        RESTAURANT_PROJECT_STATE.items[2]!,
        // Inactive, tentative -> NOT in checklist
        RESTAURANT_PROJECT_STATE.items[3]!,
        // Builder-edited retaining old evidence AND marked reviewed -> NOT in client-confirmed checklist!
        {
          ...RESTAURANT_PROJECT_STATE.items[0]!,
          id: "item_builder_rewritten",
          title: "Custom rewritten online menu",
          provenance: "builder-edited",
          commitment: "confirmed",
          reviewStatus: "reviewed",
        },
      ],
      decisions: [
        RESTAURANT_PROJECT_STATE.decisions[0]!,
        {
          id: "dec_resolved",
          title: "Resolved question",
          question: "Should we use HTTPS?",
          linkedItemIds: [],
          evidence: [],
          origin: "missing",
          impact: "detail",
          status: "resolved",
          options: [],
          answer: { optionId: null, text: "Yes", evidence: [] },
        },
        {
          id: "dec_deactivated",
          title: "Deactivated question",
          question: "Unused question?",
          linkedItemIds: [],
          evidence: [],
          origin: "missing",
          impact: "detail",
          status: "deactivated",
          options: [],
          answer: null,
        },
      ],
    };

    const snapshot = structuredClone(state);
    const result = compileArtifacts(state);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { brief, checklist, questions, exclusions } = result.value;

    // Checklist contains ONLY the reviewed client-quoted confirmed item
    expect(checklist).toHaveLength(1);
    expect(checklist[0]!.itemId).toBe("item_menu");
    expect(checklist[0]!.text).toMatch(/To be confirmed/i);

    // Builder-edited item is clearly separated in the brief, NOT in checklist
    expect(checklist.some((c) => c.itemId === "item_builder_rewritten")).toBe(false);
    expect(brief).toMatch(/Builder-added or edited proposals/i);
    expect(brief).toContain("Custom rewritten online menu");

    // Pending-review item is separated in brief
    expect(brief).toMatch(/Pending review/i);
    expect(brief).toContain("Table booking form");

    // Exclusions hold explicit excluded items only
    expect(exclusions).toEqual([
      {
        itemId: "item_loyalty_exclusion",
        text: "Loyalty points and mobile app",
      },
    ]);

    // Questions contain ONLY open decisions (resolved and deactivated omitted)
    expect(questions.map((q) => q.decisionId)).toEqual(["dec_ordering_method"]);
    expect(questions[0]!.impact).toBe("quote-blocking");

    // Recommendations stay isolated in brief
    expect(brief).toMatch(/Recommendations \(separate from client scope\)/i);
    expect(brief).toContain("Add allergen labels");

    // Deterministic & non-mutating
    const second = compileArtifacts(state);
    expect(second).toEqual(result);
    expect(state).toEqual(snapshot);
  });

  it("returns structured error for invalid project state", () => {
    const invalid: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      items: [
        {
          ...RESTAURANT_PROJECT_STATE.items[0]!,
          evidence: [],
        },
      ],
    };
    const result = compileArtifacts(invalid);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("EVIDENCE_NOT_FOUND");
    }
  });
});
