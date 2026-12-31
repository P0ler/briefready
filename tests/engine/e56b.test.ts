import { describe, expect, it } from "vitest";
import type { ProjectState, Source } from "@/lib/contracts";
import { detectGaps, validateExtraction } from "@/lib/engine";
import { sentenceContextAround } from "@/lib/engine/shared";
import { SYNTHETIC_CREATED_AT } from "../fixtures";

describe("E5.6B live smoke test engine corrections", () => {
  it("does not cross sentence boundaries when a quote includes trailing punctuation", () => {
    const text = "Budget is INR 20,000. We don't need online payments for now.";
    const quote = "Budget is INR 20,000.";
    const source: Source = {
      id: "src_e56b_boundary",
      kind: "initial",
      text,
      createdAt: SYNTHETIC_CREATED_AT,
    };

    const ctx = sentenceContextAround(text, 0, quote.length);
    expect(ctx).toBe("Budget is INR 20,000.");
    expect(ctx).not.toContain("don't");

    const checked = validateExtraction(source, {
      projectTitle: "Restaurant website",
      items: [
        {
          tempId: "item_budget",
          title: "Budget is INR 20,000",
          description: "",
          commitment: "confirmed",
          specStatus: "actionable",
          evidenceQuotes: [quote],
          linkedDecisionTempIds: [],
        },
        {
          tempId: "item_payments",
          title: "No online payments",
          description: "",
          commitment: "excluded",
          specStatus: "actionable",
          evidenceQuotes: ["We don't need online payments for now."],
          linkedDecisionTempIds: [],
        },
      ],
      decisions: [],
      dependencies: [],
      recommendations: [],
    });

    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(
      checked.value.reviewFlags.some((f) => f.itemId === "item_budget")
    ).toBe(false);
    // E9.2: expected negation on an explicitly excluded item does not emit a noisy warning.
    expect(
      checked.value.reviewFlags.some((f) => f.itemId === "item_payments")
    ).toBe(false);
  });

  it("does not split sentence context on decimal numbers", () => {
    const text = "Price is 1250.50 USD. Maybe we can adjust later.";
    expect(sentenceContextAround(text, 9, 16)).toBe("Price is 1250.50 USD");
  });

  it("asks about budget inclusions instead of repeating amount question when confirmed budget is under-specified", () => {
    const text = "I need a restaurant website. Budget is INR 20,000.";
    const quote = "Budget is INR 20,000.";
    const start = text.indexOf(quote);
    const project: ProjectState = {
      schemaVersion: 1,
      id: "proj_e56b_budget",
      title: "Restaurant website",
      version: 1,
      createdAt: SYNTHETIC_CREATED_AT,
      updatedAt: SYNTHETIC_CREATED_AT,
      sources: [
        {
          id: "src_1",
          kind: "initial",
          text,
          createdAt: SYNTHETIC_CREATED_AT,
        },
      ],
      items: [
        {
          id: "item_budget",
          title: "Budget is INR 20,000",
          description: "",
          provenance: "client-quoted",
          commitment: "confirmed",
          specStatus: "under-specified",
          lifecycle: "active",
          reviewStatus: "pending",
          evidence: [{ sourceId: "src_1", quote, start, end: start + quote.length }],
          linkedDecisionIds: [],
        },
      ],
      decisions: [],
      dependencies: [],
      recommendations: [],
      revisions: [],
      reviewFlags: [],
    };

    const budgetGap = detectGaps(project).find(
      (g) => g.recordId === "general.budget"
    );
    expect(budgetGap).toBeDefined();
    expect(budgetGap?.message).toMatch(/includes taxes, hosting/i);
    expect(budgetGap?.message).not.toMatch(/approximate/i);
  });

  it("triggers website.ordering_method for 'able to order food' without affecting informational sites", () => {
    const restaurant: ProjectState = {
      schemaVersion: 1,
      id: "proj_e56b_order",
      title: "Restaurant website",
      version: 1,
      createdAt: SYNTHETIC_CREATED_AT,
      updatedAt: SYNTHETIC_CREATED_AT,
      sources: [
        {
          id: "src_1",
          kind: "initial",
          text: "I need a modern restaurant website. Customers should be able to order food.",
          createdAt: SYNTHETIC_CREATED_AT,
        },
      ],
      items: [],
      decisions: [],
      dependencies: [],
      recommendations: [],
      revisions: [],
      reviewFlags: [],
    };
    expect(detectGaps(restaurant).map((g) => g.recordId)).toContain(
      "website.ordering_method"
    );

    const infoSite: ProjectState = {
      ...restaurant,
      id: "proj_e56b_info",
      sources: [
        {
          id: "src_2",
          kind: "initial",
          text: "I need a simple informational website with About and Contact pages.",
          createdAt: SYNTHETIC_CREATED_AT,
        },
      ],
    };
    expect(detectGaps(infoSite).map((g) => g.recordId)).not.toContain(
      "website.ordering_method"
    );
  });
});
