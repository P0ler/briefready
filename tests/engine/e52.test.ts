import { describe, expect, it } from "vitest";
import type { Decision, ProjectState } from "@/lib/contracts";
import {
  compileArtifacts,
  detectGaps,
  propagateDependencies,
  removeItem,
  reopenDecision,
  resolveDecision,
} from "@/lib/engine";
import {
  RESTAURANT_PROJECT_STATE,
  SYNTHETIC_CREATED_AT,
  SYNTHETIC_REPLY_AT,
} from "../fixtures";

function makeProject(
  title: string,
  text: string,
  decisions: Decision[] = []
): ProjectState {
  return {
    schemaVersion: 1,
    id: "proj_e52",
    title,
    version: 1,
    createdAt: SYNTHETIC_CREATED_AT,
    updatedAt: SYNTHETIC_CREATED_AT,
    sources: [
      { id: "src_1", kind: "initial", text, createdAt: SYNTHETIC_CREATED_AT },
    ],
    items: [],
    decisions,
    dependencies: [],
    recommendations: [],
    revisions: [],
    reviewFlags: [],
  };
}

describe("E5.2: removeItem", () => {
  it("supersedes an item without deleting evidence, removes it from deliverables, and prevents reactivation", () => {
    const snapshot = structuredClone(RESTAURANT_PROJECT_STATE);
    const result = removeItem({
      project: RESTAURANT_PROJECT_STATE,
      itemId: "item_menu",
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_remove_menu",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.version).toBe(RESTAURANT_PROJECT_STATE.version + 1);
    const removed = result.value.items.find((i) => i.id === "item_menu");
    expect(removed?.lifecycle).toBe("superseded");
    // Evidence retained and commitment NOT converted into client-confirmed exclusion
    expect(removed?.evidence.length).toBeGreaterThan(0);
    expect(removed?.commitment).toBe("confirmed");

    // Recorded in revision history & open review flag resolved
    const rev = result.value.revisions.at(-1)!;
    expect(
      rev.changes.some(
        (c) =>
          c.type === "supersede_item" &&
          c.itemId === "item_menu" &&
          c.previousLifecycle === "active" &&
          c.nextLifecycle === "superseded"
      )
    ).toBe(true);
    expect(
      result.value.reviewFlags.find((f) => f.id === "flag_menu_underspec")?.status
    ).toBe("resolved");

    // Removed from compiled checklist and exclusions
    const artifacts = compileArtifacts(result.value);
    expect(artifacts.ok).toBe(true);
    if (artifacts.ok) {
      expect(
        artifacts.value.checklist.some((c) => c.itemId === "item_menu")
      ).toBe(false);
      expect(
        artifacts.value.exclusions.some((e) => e.itemId === "item_menu")
      ).toBe(false);
    }

    // Propagation never reactivates superseded item
    const propagated = propagateDependencies(result.value);
    expect(propagated.ok).toBe(true);
    if (propagated.ok) {
      expect(
        propagated.value.items.find((i) => i.id === "item_menu")?.lifecycle
      ).toBe("superseded");
    }

    // Input immutability
    expect(RESTAURANT_PROJECT_STATE).toEqual(snapshot);

    // Repeated removal rejected explicitly
    const repeated = removeItem({
      project: result.value,
      itemId: "item_menu",
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_remove_again",
    });
    expect(repeated.ok).toBe(false);
    if (!repeated.ok) expect(repeated.error.code).toBe("INVALID_TRANSITION");

    // Nonexistent item rejected explicitly
    const missing = removeItem({
      project: RESTAURANT_PROJECT_STATE,
      itemId: "item_does_not_exist",
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_missing",
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe("NOT_FOUND");
  });
});

describe("E5.2: reopenDecision", () => {
  it("reopens a resolved decision, preserves previous answer in history, reevaluates dependencies, and shows in questions", () => {
    const resolved = resolveDecision({
      project: RESTAURANT_PROJECT_STATE,
      decisionId: "dec_ordering_method",
      answer: {
        optionId: "opt_online_pay",
        text: "Online payment checkout",
        evidence: [],
      },
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_resolve_1",
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(
      resolved.value.items.find((i) => i.id === "item_ordering_gateway")?.lifecycle
    ).toBe("active");

    const snapshot = structuredClone(resolved.value);
    const reopened = reopenDecision({
      project: resolved.value,
      decisionId: "dec_ordering_method",
      now: "2026-12-31T08:00:00.000Z",
      revisionId: "rev_reopen_1",
    });
    expect(reopened.ok).toBe(true);
    if (!reopened.ok) return;

    expect(reopened.value.version).toBe(resolved.value.version + 1);
    const dec = reopened.value.decisions.find(
      (d) => d.id === "dec_ordering_method"
    );
    expect(dec?.status).toBe("open");
    expect(dec?.answer).toBeNull();

    // Previous answer preserved in revision history
    const rev = reopened.value.revisions.at(-1)!;
    expect(
      rev.changes.some(
        (c) =>
          c.type === "reopen_decision" &&
          c.decisionId === "dec_ordering_method" &&
          c.previousAnswer?.optionId === "opt_online_pay"
      )
    ).toBe(true);

    // Dependent item goes back to inactive since trigger is now unanswered
    expect(
      reopened.value.items.find((i) => i.id === "item_ordering_gateway")?.lifecycle
    ).toBe("inactive");

    // Reopened question appears in compiled artifacts
    const artifacts = compileArtifacts(reopened.value);
    expect(artifacts.ok).toBe(true);
    if (artifacts.ok) {
      expect(
        artifacts.value.questions.some(
          (q) => q.decisionId === "dec_ordering_method"
        )
      ).toBe(true);
    }

    // Input immutability
    expect(resolved.value).toEqual(snapshot);

    // Reopening already-open decision fails explicitly
    const alreadyOpen = reopenDecision({
      project: reopened.value,
      decisionId: "dec_ordering_method",
      now: "2026-12-31T08:05:00.000Z",
      revisionId: "rev_reopen_again",
    });
    expect(alreadyOpen.ok).toBe(false);
    if (!alreadyOpen.ok) {
      expect(alreadyOpen.error.code).toBe("INVALID_TRANSITION");
    }
  });

  it("refuses to reopen a deactivated decision", () => {
    const withDeactivated: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      decisions: [
        ...RESTAURANT_PROJECT_STATE.decisions,
        {
          id: "dec_off",
          title: "Inactive question",
          question: "Not needed?",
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

    const result = reopenDecision({
      project: withDeactivated,
      decisionId: "dec_off",
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_reopen_off",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("INVALID_TRANSITION");
  });
});

describe("E5.2: cross-domain deadline & budget gap detection", () => {
  it("detects missing deadline and budget across website, design, and general, and deduplicates turnaround on video", () => {
    const websiteIds = detectGaps(
      makeProject("Site", "We need an informational website with 4 pages.")
    ).map((g) => g.recordId);
    expect(websiteIds).toContain("general.deadline");
    expect(websiteIds).toContain("general.budget");

    const designIds = detectGaps(
      makeProject("Logo", "We need a digital-only logo design.")
    ).map((g) => g.recordId);
    expect(designIds).toContain("general.deadline");
    expect(designIds).toContain("general.budget");

    const videoIds = detectGaps(
      makeProject("Videos", "Weekly YouTube video editing from raw footage.")
    ).map((g) => g.recordId);
    expect(videoIds).toContain("video.turnaround");
    expect(videoIds).not.toContain("general.deadline");
    expect(videoIds).toContain("general.budget");

    const generalIds = detectGaps(
      makeProject("Ops", "Help streamline our quarterly vendor workflow.")
    ).map((g) => g.recordId);
    expect(generalIds).toContain("general.deadline");
    expect(generalIds).toContain("general.budget");
  });

  it("does not duplicate existing resolved budget or AI-discovered deadline decisions and stays idempotent", () => {
    const project = makeProject(
      "Site",
      "We need a website. Mentioning budget roughly without deciding.",
      [
        {
          id: "dec_ai_launch",
          title: "Launch date",
          question: "When is the target launch date for the website?",
          linkedItemIds: [],
          evidence: [],
          origin: "missing",
          impact: "quote-blocking",
          status: "open",
          options: [],
          answer: null,
        },
        {
          id: "general.budget",
          title: "Budget boundaries",
          question: "What is the target budget range or cap?",
          linkedItemIds: [],
          evidence: [],
          origin: "missing",
          impact: "effort-shaping",
          status: "resolved",
          options: [],
          answer: { optionId: null, text: "Under $2,000", evidence: [] },
        },
      ]
    );

    const first = detectGaps(project);
    const second = detectGaps(project);
    expect(first).toEqual(second);

    const ids = first.map((g) => g.recordId);
    expect(ids).toContain("dec_ai_launch");
    expect(ids).not.toContain("general.deadline");
    expect(ids).not.toContain("general.budget");
  });

  it("suppresses deadline and budget templates when explicit values exist in confirmed actionable items", () => {
    const text =
      "We need a website. Launch deadline: March 15, 2027. Budget cap: $5,000 fixed.";
    const project: ProjectState = {
      ...makeProject("Website With Terms", text),
      items: [
        {
          id: "item_deadline",
          title: "Launch deadline: March 15, 2027",
          description: "Target launch date",
          provenance: "client-quoted",
          commitment: "confirmed",
          specStatus: "actionable",
          lifecycle: "active",
          reviewStatus: "pending",
          evidence: [
            {
              sourceId: "src_1",
              quote: "Launch deadline: March 15, 2027",
              start: text.indexOf("Launch deadline: March 15, 2027"),
              end:
                text.indexOf("Launch deadline: March 15, 2027") +
                "Launch deadline: March 15, 2027".length,
            },
          ],
          linkedDecisionIds: [],
        },
        {
          id: "item_budget",
          title: "Budget cap: $5,000 fixed",
          description: "Approved project budget",
          provenance: "client-quoted",
          commitment: "confirmed",
          specStatus: "actionable",
          lifecycle: "active",
          reviewStatus: "pending",
          evidence: [
            {
              sourceId: "src_1",
              quote: "Budget cap: $5,000 fixed",
              start: text.indexOf("Budget cap: $5,000 fixed"),
              end:
                text.indexOf("Budget cap: $5,000 fixed") +
                "Budget cap: $5,000 fixed".length,
            },
          ],
          linkedDecisionIds: [],
        },
      ],
    };

    const ids = detectGaps(project).map((g) => g.recordId);
    expect(ids).not.toContain("general.deadline");
    expect(ids).not.toContain("general.budget");
  });

  it("refines approximate budget into a narrower confirmation question instead of repeating the generic prompt", () => {
    const text = "We need a website with a budget around $2,000.";
    const project: ProjectState = {
      ...makeProject("Website Approx Budget", text),
      items: [
        {
          id: "item_approx_budget",
          title: "Budget around $2,000",
          description: "Approximate range mentioned by client",
          provenance: "client-quoted",
          commitment: "tentative",
          specStatus: "under-specified",
          lifecycle: "active",
          reviewStatus: "pending",
          evidence: [
            {
              sourceId: "src_1",
              quote: "budget around $2,000",
              start: text.indexOf("budget around $2,000"),
              end:
                text.indexOf("budget around $2,000") +
                "budget around $2,000".length,
            },
          ],
          linkedDecisionIds: [],
        },
      ],
    };

    const budgetGap = detectGaps(project).find(
      (g) => g.recordId === "general.budget"
    );
    expect(budgetGap).toBeDefined();
    expect(budgetGap?.message).toMatch(/approximate.*budget/i);
  });

  it("keeps vague deadlines such as ASAP unresolved", () => {
    const text = "We need a website launched ASAP.";
    const project: ProjectState = {
      ...makeProject("Website ASAP", text),
      items: [
        {
          id: "item_vague_deadline",
          title: "Launch deadline: ASAP",
          description: "No exact date provided",
          provenance: "client-quoted",
          commitment: "confirmed",
          specStatus: "actionable",
          lifecycle: "active",
          reviewStatus: "pending",
          evidence: [
            {
              sourceId: "src_1",
              quote: "launched ASAP",
              start: text.indexOf("launched ASAP"),
              end: text.indexOf("launched ASAP") + "launched ASAP".length,
            },
          ],
          linkedDecisionIds: [],
        },
      ],
    };

    const ids = detectGaps(project).map((g) => g.recordId);
    expect(ids).toContain("general.deadline");
  });

  it("suppresses video turnaround and deadline questions when explicit turnaround is established", () => {
    const text =
      "Weekly YouTube video editing. Delivery turnaround: 5 business days.";
    const project: ProjectState = {
      ...makeProject("Video Turnaround Set", text),
      items: [
        {
          id: "item_turnaround",
          title: "Delivery turnaround: 5 business days",
          description: "Confirmed schedule",
          provenance: "client-quoted",
          commitment: "confirmed",
          specStatus: "actionable",
          lifecycle: "active",
          reviewStatus: "pending",
          evidence: [
            {
              sourceId: "src_1",
              quote: "Delivery turnaround: 5 business days",
              start: text.indexOf("Delivery turnaround: 5 business days"),
              end:
                text.indexOf("Delivery turnaround: 5 business days") +
                "Delivery turnaround: 5 business days".length,
            },
          ],
          linkedDecisionIds: [],
        },
      ],
    };

    const ids = detectGaps(project).map((g) => g.recordId);
    expect(ids).not.toContain("video.turnaround");
    expect(ids).not.toContain("general.deadline");
  });
});
