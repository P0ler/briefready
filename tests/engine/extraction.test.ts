import { describe, expect, it } from "vitest";
import type { ExtractionDraft, Source } from "@/lib/contracts";
import { validateExtraction } from "@/lib/engine";
import {
  RESTAURANT_EXTRACTION_DRAFT,
  RESTAURANT_INITIAL_SOURCE,
} from "../fixtures";

describe("validateExtraction", () => {
  it("validates the restaurant fixture while preserving commitment, specStatus, and recommendation isolation", () => {
    const result = validateExtraction(
      RESTAURANT_INITIAL_SOURCE,
      RESTAURANT_EXTRACTION_DRAFT
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.draft.items).toHaveLength(4);
    expect(result.value.draft.decisions).toHaveLength(1);
    expect(result.value.draft.dependencies).toHaveLength(1);
    expect(result.value.draft.recommendations).toHaveLength(1);

    const menu = result.value.draft.items.find((i) => i.tempId === "item_menu");
    expect(menu?.commitment).toBe("confirmed");
    expect(menu?.specStatus).toBe("under-specified");

    const excluded = result.value.draft.items.find(
      (i) => i.tempId === "item_loyalty_exclusion"
    );
    expect(excluded?.commitment).toBe("excluded");

    const tentative = result.value.draft.items.find(
      (i) => i.tempId === "item_ordering_gateway"
    );
    expect(tentative?.commitment).toBe("tentative");

    // Recommendations must stay isolated from items
    expect(
      result.value.draft.items.some((i) =>
        i.title.toLowerCase().includes("allergen")
      )
    ).toBe(false);
  });

  it("quarantines duplicate tempIds, fabricated quotes, and dangling references safely", () => {
    const badDraft: ExtractionDraft = {
      projectTitle: "Mixed Draft",
      items: [
        {
          tempId: "dup_item",
          title: "Online menu",
          description: "Valid item",
          commitment: "confirmed",
          specStatus: "under-specified",
          evidenceQuotes: ["an online menu with prices and photos"],
          linkedDecisionTempIds: ["missing_dec"],
        },
        {
          tempId: "dup_item",
          title: "Duplicate online menu",
          description: "Duplicate tempId should be quarantined",
          commitment: "confirmed",
          specStatus: "actionable",
          evidenceQuotes: ["a table booking form"],
          linkedDecisionTempIds: [],
        },
        {
          tempId: "fabricated_item",
          title: "Crypto payments",
          description: "Not in source",
          commitment: "confirmed",
          specStatus: "actionable",
          evidenceQuotes: ["accept Bitcoin payments"],
          linkedDecisionTempIds: [],
        },
      ],
      decisions: [
        {
          tempId: "dec_1",
          title: "Booking fields",
          question: "Which fields should the booking form include?",
          linkedItemTempIds: ["fabricated_item", "dup_item"],
          evidenceQuotes: ["a table booking form"],
          origin: "missing",
          impact: "effort-shaping",
          options: [
            { tempId: "opt_a", label: "Basic" },
            { tempId: "opt_a", label: "Duplicate option" },
          ],
        },
      ],
      dependencies: [
        {
          triggerDecisionTempId: "dec_1",
          condition: { operator: "equals", optionTempId: "missing_opt" },
          effects: [
            { targetType: "item", targetTempId: "dup_item", action: "activate" },
          ],
        },
      ],
      recommendations: [],
    };

    const result = validateExtraction(RESTAURANT_INITIAL_SOURCE, badDraft);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Only the first valid item survived
    expect(result.value.draft.items).toHaveLength(1);
    expect(result.value.draft.items[0]!.tempId).toBe("dup_item");
    expect(result.value.draft.items[0]!.linkedDecisionTempIds).toEqual([]);

    // Dangling item ref removed and duplicate option dropped
    expect(result.value.draft.decisions[0]!.linkedItemTempIds).toEqual([
      "dup_item",
    ]);
    expect(result.value.draft.decisions[0]!.options).toHaveLength(1);

    // Invalid dependency quarantined
    expect(result.value.draft.dependencies).toHaveLength(0);
    expect(result.value.reviewFlags.length).toBeGreaterThanOrEqual(4);
  });

  it("flags negation and retraction contextual signals without altering semantic fields", () => {
    const source: Source = {
      id: "src_signals",
      kind: "reply",
      text: "Actually, scratch that — no SMS notifications, maybe email alerts instead.",
      createdAt: "2026-12-31T07:00:00.000Z",
    };

    const draft: ExtractionDraft = {
      projectTitle: "Signal Check",
      items: [
        {
          tempId: "item_alerts",
          title: "Email alerts",
          description: "Alert option",
          commitment: "tentative",
          specStatus: "under-specified",
          evidenceQuotes: ["maybe email alerts instead"],
          linkedDecisionTempIds: [],
        },
      ],
      decisions: [],
      dependencies: [],
      recommendations: [],
    };

    const result = validateExtraction(source, draft);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const flagReasons = result.value.reviewFlags.map((f) => f.reason).join(" ");
    expect(flagReasons).toMatch(/retraction/i);
    expect(flagReasons).toMatch(/negation/i);
    expect(flagReasons).toMatch(/uncertainty/i);
    // Semantic fields remain untouched for human review / verifier
    expect(result.value.draft.items[0]!.commitment).toBe("tentative");
  });

  it("does not mutate the input draft", () => {
    const snapshot = structuredClone(RESTAURANT_EXTRACTION_DRAFT);
    const result = validateExtraction(
      RESTAURANT_INITIAL_SOURCE,
      RESTAURANT_EXTRACTION_DRAFT
    );

    expect(result.ok).toBe(true);
    expect(RESTAURANT_EXTRACTION_DRAFT).toEqual(snapshot);
  });
});
