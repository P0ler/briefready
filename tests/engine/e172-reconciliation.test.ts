import { describe, expect, it } from "vitest";
import type { ExtractionDraft, ProjectState, ReplyDraft, Source } from "@/lib/contracts";
import {
  applyProposal,
  buildProposalFromReply,
  compileArtifacts,
  createProjectState,
  getOpenQuoteBlockers,
  isDecisionRelevantToCurrentScope,
  validateExtraction,
} from "@/lib/engine";

function makeInitialState(text: string, items: ExtractionDraft["items"], decisions: ExtractionDraft["decisions"] = []): ProjectState {
  const src: Source = {
    id: "s1",
    kind: "initial",
    text,
    createdAt: "2027-01-01T00:00:00.000Z",
    sequence: 1,
  };
  const val = validateExtraction(src, {
    projectTitle: "Test Project",
    items,
    decisions,
    dependencies: [],
    recommendations: [],
  });
  if (!val.ok) throw new Error(val.error.message);
  const st = createProjectState({
    projectId: "p1",
    source: src,
    draft: val.value.draft,
    now: "2027-01-01T00:00:00.000Z",
  });
  if (!st.ok) throw new Error(st.error.message);
  return st.value;
}

describe("E17.2 — Authoritative state and artifact reconciliation", () => {
  it("renders material item descriptions in compiled brief and checklist without duplication (V4-08 pattern)", () => {
    const base = makeInitialState("RSVP form required. Exact title.", [
      {
        tempId: "i1",
        title: "RSVP form",
        description: "Collect guest count and veg/non-veg option",
        commitment: "confirmed",
        specStatus: "actionable",
        evidenceQuotes: ["RSVP form required."],
        linkedDecisionTempIds: [],
      },
      {
        tempId: "i2",
        title: "Exact title",
        description: "Exact title",
        commitment: "confirmed",
        specStatus: "actionable",
        evidenceQuotes: ["Exact title."],
        linkedDecisionTempIds: [],
      },
    ]);
    const reviewed: ProjectState = {
      ...base,
      items: base.items.map((i) => ({ ...i, reviewStatus: "reviewed" as const })),
    };

    const compiled = compileArtifacts(reviewed);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.value.brief).toContain("RSVP form: Collect guest count and veg/non-veg option");
    expect(compiled.value.checklist.some((c) => c.text === "RSVP form: Collect guest count and veg/non-veg option")).toBe(true);
    // Avoid duplicating description when identical to title.
    expect(compiled.value.brief).not.toContain("Exact title: Exact title");
  });

  it("isolates definite revision clause from adjacent conditional clause (V4-07 pattern)", () => {
    const base = makeInitialState(
      "Create 3 vertical launch reels (30s each). Client will send raw footage by Monday.",
      [
        {
          tempId: "i1",
          title: "Create 3 vertical launch reels (30s each)",
          description: "",
          commitment: "confirmed",
          specStatus: "actionable",
          evidenceQuotes: ["Create 3 vertical launch reels (30s each)."],
          linkedDecisionTempIds: [],
        },
        {
          tempId: "i2",
          title: "Client will send raw footage by Monday",
          description: "",
          commitment: "confirmed",
          specStatus: "actionable",
          evidenceQuotes: ["Client will send raw footage by Monday."],
          linkedDecisionTempIds: [],
        },
      ]
    );
    const replySrc: Source = {
      id: "s2",
      kind: "reply",
      text: "Quick update: raw footage is actually arriving Wednesday now, and we want 4 reels instead of 3 if you can keep the same timeline.",
      createdAt: "2027-01-01T00:05:00.000Z",
      sequence: 2,
    };
    const replyDraft: ReplyDraft = {
      summary: "Wednesday footage update and conditional 4 reels request",
      newItems: [],
      itemUpdates: [
        {
          targetItemId: base.items[0]!.id,
          title: "Create 4 vertical launch reels (30s each)",
          evidenceQuotes: [replySrc.text],
        },
        {
          targetItemId: base.items[1]!.id,
          title: "Client will send raw footage by Wednesday",
          evidenceQuotes: [replySrc.text],
        },
      ],
      decisionResolutions: [],
      newDecisions: [],
      newRecommendations: [],
    };

    const prop = buildProposalFromReply({
      project: base,
      source: replySrc,
      replyDraft,
      proposalId: "prop-v407",
    });
    expect(prop.ok).toBe(true);
    if (!prop.ok) return;

    // Definite Wednesday footage update applies directly (update_item).
    expect(
      prop.value.changes.some(
        (c) => c.type === "update_item" && c.itemId === base.items[1]!.id
      )
    ).toBe(true);
    // Conditional 4-reels change stays held open in a pendingChange decision.
    expect(
      prop.value.changes.some(
        (c) =>
          c.type === "add_decision" &&
          c.decision.pendingChange?.targetItemId === base.items[0]!.id
      )
    ).toBe(true);
  });

  it("keeps hold when coordinated clauses remain ambiguous", () => {
    const base = makeInitialState("Include website gallery.", [
      {
        tempId: "i1",
        title: "Include website gallery",
        description: "",
        commitment: "confirmed",
        specStatus: "actionable",
        evidenceQuotes: ["Include website gallery."],
        linkedDecisionTempIds: [],
      },
    ]);
    const replySrc: Source = {
      id: "s2",
      kind: "reply",
      text: "Update website gallery layout, and keep website gallery optional if budget is tight.",
      createdAt: "2027-01-01T00:05:00.000Z",
      sequence: 2,
    };
    const prop = buildProposalFromReply({
      project: base,
      source: replySrc,
      replyDraft: {
        summary: "Ambiguous gallery update",
        newItems: [],
        itemUpdates: [
          {
            targetItemId: base.items[0]!.id,
            title: "Website gallery layout",
            evidenceQuotes: [replySrc.text],
          },
        ],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop-ambig",
    });
    expect(prop.ok).toBe(true);
    if (!prop.ok) return;
    // Ambiguous across both clauses -> conservatively held open.
    expect(prop.value.changes.some((c) => c.type === "add_decision")).toBe(true);
    expect(prop.value.changes.some((c) => c.type === "update_item")).toBe(false);
  });

  it("assigns explicit kind to review flags and retires obsolete advisory flags on supersede without closing persistent gates", () => {
    const base = makeInitialState("Add recurring invoices.", [
      {
        tempId: "i1",
        title: "Recurring invoices",
        description: "",
        commitment: "confirmed",
        specStatus: "actionable",
        evidenceQuotes: ["Add recurring invoices."],
        linkedDecisionTempIds: [],
      },
    ]);
    const withFlags: ProjectState = {
      ...base,
      reviewFlags: [
        { id: "f_adv", itemId: base.items[0]!.id, reason: "Recovered exact evidence note", status: "open", kind: "advisory" },
        { id: "f_conf", itemId: base.items[0]!.id, reason: "Unresolved conflict gate", status: "open", kind: "conflict" },
      ],
    };

    const replySrc: Source = {
      id: "s2",
      kind: "reply",
      text: "Skip recurring invoices for now.",
      createdAt: "2027-01-01T00:05:00.000Z",
      sequence: 2,
    };
    const prop = buildProposalFromReply({
      project: withFlags,
      source: replySrc,
      replyDraft: {
        summary: "Withdraw recurring invoices",
        newItems: [],
        itemUpdates: [
          {
            targetItemId: base.items[0]!.id,
            supersede: true,
            evidenceQuotes: ["Skip recurring invoices for now."],
          },
        ],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop-sup",
    });
    expect(prop.ok).toBe(true);
    if (!prop.ok) return;
    expect(prop.value.reviewFlags.every((f) => f.kind !== undefined)).toBe(true);

    const applied = applyProposal({
      project: withFlags,
      proposal: prop.value,
      now: "2027-01-01T00:06:00.000Z",
      revisionId: "rev-sup",
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.value.reviewFlags.find((f) => f.id === "f_adv")?.status).toBe("resolved");
    expect(applied.value.reviewFlags.find((f) => f.id === "f_conf")?.status).toBe("open");
  });

  it("hides open questions linked exclusively to superseded items while preserving decision history", () => {
    const base = makeInitialState(
      "Recurring invoices might be needed.",
      [
        {
          tempId: "i1",
          title: "Recurring invoices",
          description: "",
          commitment: "tentative",
          specStatus: "under-specified",
          evidenceQuotes: ["Recurring invoices might be needed."],
          linkedDecisionTempIds: [],
        },
      ],
      [
        {
          tempId: "d1",
          title: "Recurring invoices cadence",
          question: "How often should recurring invoices run?",
          linkedItemTempIds: ["i1"],
          evidenceQuotes: ["Recurring invoices might be needed."],
          origin: "missing",
          impact: "effort-shaping",
          options: [
            { tempId: "o1", label: "Monthly" },
            { tempId: "o2", label: "Quarterly" },
          ],
        },
      ]
    );
    const superseded: ProjectState = {
      ...base,
      items: base.items.map((i) => ({ ...i, lifecycle: "superseded" as const })),
    };

    const compiled = compileArtifacts(superseded);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.value.questions.some((q) => q.text === "How often should recurring invoices run?")).toBe(false);
    expect(compiled.value.brief).not.toContain("How often should recurring invoices run?");
    // Underlying decision history stays intact in state.
    expect(superseded.decisions.some((d) => d.question === "How often should recurring invoices run?")).toBe(true);
  });

  it("keeps conservative hold on shared trailing approval conditions and exceptions across coordinated clauses", () => {
    const base = makeInitialState(
      "Update logo colors. Update font weights.",
      [
        {
          tempId: "i1",
          title: "Update logo colors",
          description: "",
          commitment: "confirmed",
          specStatus: "actionable",
          evidenceQuotes: ["Update logo colors."],
          linkedDecisionTempIds: [],
        },
        {
          tempId: "i2",
          title: "Update font weights",
          description: "",
          commitment: "confirmed",
          specStatus: "actionable",
          evidenceQuotes: ["Update font weights."],
          linkedDecisionTempIds: [],
        },
      ]
    );
    const sharedApproval: Source = {
      id: "s2",
      kind: "reply",
      text: "Change logo colors to navy, and change font weights to bold if approved by the board.",
      createdAt: "2027-01-01T00:05:00.000Z",
      sequence: 2,
    };
    const prop = buildProposalFromReply({
      project: base,
      source: sharedApproval,
      replyDraft: {
        summary: "Logo and font update pending board approval",
        newItems: [],
        itemUpdates: [
          {
            targetItemId: base.items[0]!.id,
            title: "Navy logo colors",
            evidenceQuotes: [sharedApproval.text],
          },
          {
            targetItemId: base.items[1]!.id,
            title: "Bold font weights",
            evidenceQuotes: [sharedApproval.text],
          },
        ],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop-shared-cond",
    });
    expect(prop.ok).toBe(true);
    if (!prop.ok) return;
    // Both updates remain conservatively held because trailing "if approved by the board" may govern both.
    expect(prop.value.changes.filter((c) => c.type === "update_item")).toHaveLength(0);
    expect(prop.value.changes.filter((c) => c.type === "add_decision")).toHaveLength(2);
  });

  it("keeps unrelated open questions intact when a different item is superseded", () => {
    const base = makeInitialState(
      "Add recurring invoices. Add contact form.",
      [
        {
          tempId: "i1",
          title: "Recurring invoices",
          description: "",
          commitment: "tentative",
          specStatus: "under-specified",
          evidenceQuotes: ["Add recurring invoices."],
          linkedDecisionTempIds: [],
        },
        {
          tempId: "i2",
          title: "Contact form",
          description: "",
          commitment: "confirmed",
          specStatus: "actionable",
          evidenceQuotes: ["Add contact form."],
          linkedDecisionTempIds: [],
        },
      ],
      [
        {
          tempId: "d1",
          title: "Recurring invoices cadence",
          question: "How often should recurring invoices run?",
          linkedItemTempIds: ["i1"],
          evidenceQuotes: ["Add recurring invoices."],
          origin: "missing",
          impact: "effort-shaping",
          options: [
            { tempId: "o1", label: "Monthly" },
            { tempId: "o2", label: "Quarterly" },
          ],
        },
        {
          tempId: "d2",
          title: "Contact form recipient",
          question: "Which email should receive contact form submissions?",
          linkedItemTempIds: ["i2"],
          evidenceQuotes: ["Add contact form."],
          origin: "missing",
          impact: "detail",
          options: [
            { tempId: "o1", label: "info@example.com" },
            { tempId: "o2", label: "sales@example.com" },
          ],
        },
      ]
    );
    const superseded: ProjectState = {
      ...base,
      items: base.items.map((i) =>
        i.title === "Recurring invoices" ? { ...i, lifecycle: "superseded" as const } : i
      ),
    };
    const compiled = compileArtifacts(superseded);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.value.questions.some((q) => q.text === "How often should recurring invoices run?")).toBe(false);
    expect(compiled.value.questions.some((q) => q.text === "Which email should receive contact form submissions?")).toBe(true);
  });

  it("aligns getOpenQuoteBlockers and compiler via isDecisionRelevantToCurrentScope", () => {
    const base = makeInitialState(
      "Add custom ERP sync.",
      [
        {
          tempId: "i1",
          title: "Custom ERP sync",
          description: "",
          commitment: "tentative",
          specStatus: "under-specified",
          evidenceQuotes: ["Add custom ERP sync."],
          linkedDecisionTempIds: [],
        },
      ],
      [
        {
          tempId: "d1",
          title: "ERP vendor",
          question: "Which ERP vendor needs integration?",
          linkedItemTempIds: ["i1"],
          evidenceQuotes: ["Add custom ERP sync."],
          origin: "missing",
          impact: "quote-blocking",
          options: [
            { tempId: "o1", label: "SAP" },
            { tempId: "o2", label: "Tally" },
          ],
        },
      ]
    );
    const superseded: ProjectState = {
      ...base,
      items: base.items.map((i) => ({ ...i, lifecycle: "superseded" as const })),
    };
    const dec = superseded.decisions.find((d) => d.question === "Which ERP vendor needs integration?")!;
    expect(isDecisionRelevantToCurrentScope(dec, superseded.items)).toBe(false);
    expect(
      getOpenQuoteBlockers(superseded.decisions, superseded.items).some((d) => d.id === dec.id)
    ).toBe(false);
    const compiledErp = compileArtifacts(superseded);
    expect(compiledErp.ok).toBe(true);
    if (compiledErp.ok) {
      expect(compiledErp.value.questions.some((q) => q.decisionId === dec.id)).toBe(false);
    }
    // Backwards-compatible single-argument call still works.
    expect(getOpenQuoteBlockers(superseded.decisions).some((d) => d.id === dec.id)).toBe(true);
    // Dependency-inactive linked items remain relevant.
    const inactive: ProjectState = {
      ...base,
      items: base.items.map((i) => ({ ...i, lifecycle: "inactive" as const })),
    };
    expect(isDecisionRelevantToCurrentScope(dec, inactive.items)).toBe(true);
  });
});
