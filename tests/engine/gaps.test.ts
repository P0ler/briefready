import { describe, expect, it } from "vitest";
import type { Decision, ProjectState } from "@/lib/contracts";
import {
  createProjectState,
  detectGaps,
  getOpenQuoteBlockers,
  inferProjectDomain,
  prioritizeDecisions,
} from "@/lib/engine";
import {
  RESTAURANT_EXTRACTION_DRAFT,
  RESTAURANT_INITIAL_SOURCE,
  RESTAURANT_PROJECT_STATE,
  SYNTHETIC_CREATED_AT,
} from "../fixtures";

function makeProject(title: string, text: string, decisions: Decision[] = []): ProjectState {
  return {
    schemaVersion: 1,
    id: "proj_synth",
    title,
    version: 1,
    createdAt: SYNTHETIC_CREATED_AT,
    updatedAt: SYNTHETIC_CREATED_AT,
    sources: [{ id: "src_1", kind: "initial", text, createdAt: SYNTHETIC_CREATED_AT }],
    items: [],
    decisions,
    dependencies: [],
    recommendations: [],
    revisions: [],
    reviewFlags: [],
  };
}

describe("detectGaps and adaptive domain templates", () => {
  it("preserves the AI ordering decision on the restaurant fixture without duplicating website.ordering_method", () => {
    const gaps = detectGaps(RESTAURANT_PROJECT_STATE);
    const orderingGaps = gaps.filter(
      (g) => g.kind === "unresolved-decision" && /order/i.test(g.message)
    );
    expect(orderingGaps).toHaveLength(1);
    expect(orderingGaps[0]!.recordId).toBe("dec_ordering_method");
  });

  it("does not trigger ordering, auth, or CMS questions for an informational website", () => {
    const project = makeProject(
      "Consultancy Website",
      "We need a simple informational website with About, Services, and Contact pages."
    );
    expect(inferProjectDomain(project.sources[0]!.text)).toBe("website");

    const gapIds = detectGaps(project).map((g) => g.recordId);
    expect(gapIds).not.toContain("website.ordering_method");
    expect(gapIds).not.toContain("website.auth_roles");
    expect(gapIds).not.toContain("website.cms_updates");
    expect(gapIds).toContain("website.content_source");
  });

  it("omits print-production specs for digital-only logo design", () => {
    const project = makeProject(
      "Startup Logo Design",
      "We need a logo design with digital-only deliverables for our social channels, no print."
    );
    expect(inferProjectDomain(project.sources[0]!.text)).toBe("design");

    const gapIds = detectGaps(project).map((g) => g.recordId);
    expect(gapIds).toContain("design.deliverable_formats");
    expect(gapIds).toContain("design.revision_rounds");
    expect(gapIds).not.toContain("design.print_specs");
  });

  it("activates revision limits, footage ownership, and turnaround gaps for video editing", () => {
    const project = makeProject(
      "YouTube Video Editing",
      "Need video editing for 4 YouTube videos per month from our raw footage."
    );
    expect(inferProjectDomain(project.sources[0]!.text)).toBe("video");

    const gapIds = detectGaps(project).map((g) => g.recordId);
    expect(gapIds).toContain("video.revision_rounds");
    expect(gapIds).toContain("video.footage_ownership");
    expect(gapIds).toContain("video.turnaround");
  });

  it("falls back to general templates when domain cannot be inferred reliably", () => {
    const project = makeProject(
      "Operations Initiative",
      "We want help streamlining our quarterly vendor coordination process."
    );
    expect(inferProjectDomain(project.sources[0]!.text)).toBe("general");

    const gapIds = detectGaps(project).map((g) => g.recordId);
    expect(gapIds).toContain("general.deliverables");
    expect(gapIds).toContain("general.deadline");
    expect(gapIds).toContain("general.budget");
    expect(gapIds).toContain("general.acceptance");
  });

  it("is idempotent and preserves resolved or deactivated decisions without reopening them", () => {
    const resolvedDecision: Decision = {
      id: "video.revision_rounds",
      title: "Video revision limits",
      question: "How many rounds of editing revisions are included?",
      linkedItemIds: [],
      evidence: [],
      origin: "missing",
      impact: "effort-shaping",
      status: "resolved",
      options: [{ id: "opt_2", label: "2 revision rounds" }],
      answer: { optionId: "opt_2", text: "2 revision rounds", evidence: [] },
    };

    const project = makeProject(
      "YouTube Video Editing",
      "Need video editing for 4 YouTube videos.",
      [resolvedDecision]
    );

    const first = detectGaps(project);
    const second = detectGaps(project);
    expect(first).toEqual(second);
    expect(first.map((g) => g.recordId)).not.toContain("video.revision_rounds");
    expect(project.decisions[0]!.status).toBe("resolved");
    expect(project.decisions[0]!.answer?.text).toBe("2 revision rounds");
  });

  it("integrates domain-aware missing decisions during createProjectState without duplicating AI decisions", () => {
    const result = createProjectState({
      projectId: "proj_with_gaps",
      source: RESTAURANT_INITIAL_SOURCE,
      draft: RESTAURANT_EXTRACTION_DRAFT,
      now: SYNTHETIC_CREATED_AT,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const decisionIds = result.value.decisions.map((d) => d.id);
    // AI decision dec_1 covers ordering method, so template website.ordering_method must not be added
    expect(decisionIds).toContain("dec_1");
    expect(decisionIds).not.toContain("website.ordering_method");
    expect(decisionIds).toContain("website.hosting_domain");
  });
});

describe("ScopeGuard prioritizeDecisions", () => {
  it("orders open decisions ahead of closed ones and sorts by impact stably without mutation", () => {
    const decisions: Decision[] = [
      {
        id: "d_detail_1",
        title: "Detail 1",
        question: "Detail 1?",
        linkedItemIds: [],
        evidence: [],
        origin: "missing",
        impact: "detail",
        status: "open",
        options: [],
        answer: null,
      },
      {
        id: "d_resolved_qb",
        title: "Resolved blocker",
        question: "Resolved?",
        linkedItemIds: [],
        evidence: [],
        origin: "missing",
        impact: "quote-blocking",
        status: "resolved",
        options: [],
        answer: { optionId: null, text: "Yes", evidence: [] },
      },
      {
        id: "d_effort",
        title: "Effort",
        question: "Effort?",
        linkedItemIds: [],
        evidence: [],
        origin: "missing",
        impact: "effort-shaping",
        status: "open",
        options: [],
        answer: null,
      },
      {
        id: "d_qb_1",
        title: "Blocker 1",
        question: "Blocker 1?",
        linkedItemIds: [],
        evidence: [],
        origin: "missing",
        impact: "quote-blocking",
        status: "open",
        options: [],
        answer: null,
      },
      {
        id: "d_detail_2",
        title: "Detail 2",
        question: "Detail 2?",
        linkedItemIds: [],
        evidence: [],
        origin: "missing",
        impact: "detail",
        status: "open",
        options: [],
        answer: null,
      },
    ];

    const snapshot = structuredClone(decisions);
    const ordered = prioritizeDecisions(decisions);
    expect(ordered.map((d) => d.id)).toEqual([
      "d_qb_1",
      "d_effort",
      "d_detail_1",
      "d_detail_2",
      "d_resolved_qb",
    ]);
    expect(getOpenQuoteBlockers(decisions).map((d) => d.id)).toEqual(["d_qb_1"]);
    expect(decisions).toEqual(snapshot);
  });
});
