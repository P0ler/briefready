import { describe, expect, it } from "vitest";
import type { ProjectState } from "@/lib/contracts";
import { detectGaps } from "@/lib/engine";
import { exampleState } from "@/features/workspace/example";
import { SYNTHETIC_CREATED_AT } from "../fixtures";

function makeBudgetProject(
  budgetTexts: string[],
  opts: {
    commitment?: "confirmed" | "tentative" | "excluded";
    specStatus?: "actionable" | "under-specified";
    withExistingInclusionDecision?: boolean;
  } = {}
): ProjectState {
  const sourceText = `We need a restaurant website. ${budgetTexts.join(" ")}`;
  const items = budgetTexts.map((budgetText, i) => {
    const start = sourceText.indexOf(budgetText);
    return {
      id: `item_budget_${i + 1}`,
      title: budgetText,
      description: "",
      provenance: "client-quoted" as const,
      commitment: opts.commitment ?? ("confirmed" as const),
      specStatus: opts.specStatus ?? ("actionable" as const),
      lifecycle: "active" as const,
      reviewStatus: "pending" as const,
      evidence: [
        {
          sourceId: "src_1",
          quote: budgetText,
          start,
          end: start + budgetText.length,
        },
      ],
      linkedDecisionIds: [],
    };
  });

  return {
    schemaVersion: 1,
    id: "proj_budget_reg",
    title: "Budget regression test",
    version: 1,
    createdAt: SYNTHETIC_CREATED_AT,
    updatedAt: SYNTHETIC_CREATED_AT,
    sources: [
      {
        id: "src_1",
        kind: "initial",
        text: sourceText,
        createdAt: SYNTHETIC_CREATED_AT,
      },
    ],
    items,
    decisions: opts.withExistingInclusionDecision
      ? [
          {
            id: "dec_hosting_inclusion",
            title: "Hosting and tax inclusions",
            question:
              "Does the budget include domain, hosting, and GST?",
            linkedItemIds: ["item_budget_1"],
            evidence: [],
            origin: "missing",
            impact: "effort-shaping",
            status: "open",
            options: [],
            answer: null,
          },
        ]
      : [],
    dependencies: [],
    recommendations: [],
    revisions: [],
    reviewFlags: [],
  };
}

describe("E5.3.1: budget recognition and clarification correctness", () => {
  it("suppresses generic budget question for explicit currency prefixes, suffixes, symbols, magnitudes, and upper limits", () => {
    const explicitCases = [
      "Budget is INR 20,000.",
      "Budget is ₹20,000.",
      "Budget is Rs. 20,000.",
      "Budget is INR 20k.",
      "Budget is INR 2 lakh.",
      "Budget is INR 2 lac.",
      "Budget is USD 500.",
      "Budget is $500.",
      "Budget is 500 USD.",
      "Budget is EUR 1,250.50.",
      "Budget is £2k.",
      "Budget is up to INR 20,000.",
      "Maximum budget is GBP 1,500.",
    ];

    for (const text of explicitCases) {
      const gap = detectGaps(makeBudgetProject([text])).find(
        (g) => g.recordId === "general.budget"
      );
      expect(gap, `Expected suppression for: ${text}`).toBeUndefined();
    }
  });

  it("uses targeted clarification for approximate, flexible, and historical budget amounts", () => {
    const flexibleCases = [
      "Budget is around INR 20,000.",
      "Budget was INR 20,000, but we may increase it.",
      "Budget is INR 20,000 but flexible.",
    ];

    for (const text of flexibleCases) {
      const gap = detectGaps(makeBudgetProject([text])).find(
        (g) => g.recordId === "general.budget"
      );
      expect(gap, `Expected targeted gap for: ${text}`).toBeDefined();
      expect(gap?.message).toMatch(/approximate, flexible, or prior budget/i);
    }
  });

  it("keeps generic budget question for unresolved budgets and flags conflicting amounts", () => {
    const unresolved = detectGaps(
      makeBudgetProject(["Budget is not decided yet."])
    ).find((g) => g.recordId === "general.budget");
    expect(unresolved).toBeDefined();
    expect(unresolved?.message).toMatch(/target budget range or cap/i);

    const conflict = detectGaps(
      makeBudgetProject(["Budget is INR 20,000.", "Budget is INR 35,000."])
    ).find((g) => g.recordId === "general.budget");
    expect(conflict).toBeDefined();
    expect(conflict?.message).toMatch(/conflicting budget amounts/i);
  });

  it("does not mistake unrelated monetary amounts for the project budget", () => {
    const gap = detectGaps(
      makeBudgetProject(["Delivery fee is $5 per order."])
    ).find((g) => g.recordId === "general.budget");
    expect(gap).toBeDefined();
  });

  it("preserves legitimate AI decisions about inclusions even when overall budget is explicit", () => {
    const gaps = detectGaps(
      makeBudgetProject(["Budget is INR 20,000."], {
        withExistingInclusionDecision: true,
      })
    );
    const ids = gaps.map((g) => g.recordId);
    expect(ids).not.toContain("general.budget");
    expect(ids).toContain("dec_hosting_inclusion");
  });

  it("no longer generates a redundant general.budget decision on the built-in restaurant example", () => {
    const state = exampleState();
    expect(state.decisions.map((d) => d.id)).not.toContain("general.budget");
    expect(detectGaps(state).map((g) => g.recordId)).not.toContain(
      "general.budget"
    );
  });
});
