import { describe, expect, it } from "vitest";
import type { ExtractionDraft, ProjectState, Source } from "@/lib/contracts";
import {
  compileArtifacts,
  createProjectState,
  detectGaps,
  resolveDecision,
  updateItemManually,
} from "@/lib/engine";

const NOW = "2026-12-31T14:00:00.000Z";
const src = (id: string, kind: Source["kind"], text: string): Source => ({
  id,
  kind,
  text,
  createdAt: NOW,
});

function unwrap<T>(
  result: { ok: true; value: T; warnings: string[] } | { ok: false; error: { message: string } }
): { value: T; warnings: string[] } {
  if (!result.ok) throw new Error(result.error.message);
  return { value: result.value, warnings: result.warnings };
}

describe("E7.1 — conflicting commitment protection (H6 replay)", () => {
  const h6Text =
    "Need a website for our yoga studio with class schedules. Budget is INR 25,000, though another co-founder mentioned INR 40,000. Definitely no mobile app.";

  const h6Draft: ExtractionDraft = {
    projectTitle: "Yoga Studio Website",
    items: [
      {
        tempId: "item_1",
        title: "Website with class schedules",
        description: "",
        commitment: "confirmed",
        specStatus: "actionable",
        evidenceQuotes: ["Need a website for our yoga studio with class schedules."],
        linkedDecisionTempIds: [],
      },
      {
        tempId: "item_2",
        title: "Budget is INR 25,000",
        description: "",
        commitment: "confirmed",
        specStatus: "actionable",
        evidenceQuotes: ["Budget is INR 25,000"],
        linkedDecisionTempIds: ["dec_1"],
      },
      {
        tempId: "item_3",
        title: "Co-founder suggested INR 40,000",
        description: "",
        commitment: "tentative",
        specStatus: "actionable",
        evidenceQuotes: ["though another co-founder mentioned INR 40,000"],
        linkedDecisionTempIds: ["dec_1"],
      },
    ],
    decisions: [
      {
        tempId: "dec_1",
        title: "Finalize project budget",
        question: "Which budget amount should we use for the project?",
        linkedItemTempIds: ["item_2", "item_3"],
        evidenceQuotes: ["Budget is INR 25,000, though another co-founder mentioned INR 40,000."],
        origin: "ambiguity",
        impact: "quote-blocking",
        options: [
          { tempId: "opt_1", label: "INR 25,000" },
          { tempId: "opt_2", label: "INR 40,000" },
        ],
      },
    ],
    dependencies: [],
    recommendations: [],
  };

  it("flags conflicting budget and keeps it out of agreed checklist even after ordinary review", () => {
    const created = unwrap(
      createProjectState({
        projectId: "proj_h6",
        source: src("s1", "initial", h6Text),
        draft: h6Draft,
        now: NOW,
      })
    ).value;

    const budgetItem = created.items.find((i) => i.title === "Budget is INR 25,000")!;
    expect(
      created.reviewFlags.some(
        (f) => f.itemId === budgetItem.id && f.status === "open" && /conflicting budget/i.test(f.reason)
      )
    ).toBe(true);

    // Ordinary human review must NOT release an unresolved conflicting budget into agreed deliverables.
    const reviewed = unwrap(
      updateItemManually({
        project: created,
        itemId: budgetItem.id,
        patch: { reviewStatus: "reviewed" },
        now: NOW,
        revisionId: "rev_review",
      })
    ).value;

    const artifacts = unwrap(compileArtifacts(reviewed)).value;
    expect(artifacts.checklist.map((c) => c.itemId)).not.toContain(budgetItem.id);
    expect(artifacts.brief).toContain("Conflicting commitments (pending resolution)");
    expect(artifacts.brief).toContain("Budget is INR 25,000 [conflict unresolved]");

    // Resolving the conflict decision releases the reviewed item into agreed deliverables.
    const dec = reviewed.decisions.find((d) => d.title === "Finalize project budget")!;
    const resolved = unwrap(
      resolveDecision({
        project: reviewed,
        decisionId: dec.id,
        answer: {
          optionId: dec.options[0]!.id,
          text: "INR 25,000",
          evidence: budgetItem.evidence,
        },
        now: NOW,
        revisionId: "rev_resolve",
      })
    ).value;

    const after = unwrap(compileArtifacts(resolved)).value;
    expect(after.checklist.map((c) => c.itemId)).toContain(budgetItem.id);
    expect(after.brief).not.toContain("[conflict unresolved]");

    // Resolving in favor of the COMPETING amount (INR 40,000) must keep INR 25,000 OUT of agreed scope.
    const resolvedFor40k = unwrap(
      resolveDecision({
        project: reviewed,
        decisionId: dec.id,
        answer: {
          optionId: dec.options[1]!.id,
          text: "INR 40,000",
          evidence: reviewed.items.find((i) => i.title.includes("40,000"))!.evidence,
        },
        now: NOW,
        revisionId: "rev_resolve_40k",
      })
    ).value;

    const after40k = unwrap(compileArtifacts(resolvedFor40k)).value;
    expect(after40k.checklist.map((c) => c.itemId)).not.toContain(budgetItem.id);
    expect(after40k.brief).toContain("Confirmed client commitments");
    expect(after40k.brief).toContain("- Budget is INR 40,000");
    expect(after40k.brief).toContain("Superseded conflicting commitments (not agreed)");
    expect(after40k.brief).toContain("Budget is INR 25,000 [superseded by resolved budget conflict]");

    // Manual resolution WITHOUT client evidence must NOT fabricate a client-confirmed commitment.
    const manualNoEvidence = unwrap(
      resolveDecision({
        project: reviewed,
        decisionId: dec.id,
        answer: {
          optionId: dec.options[1]!.id,
          text: "INR 40,000",
          evidence: [],
        },
        now: NOW,
        revisionId: "rev_resolve_manual",
      })
    ).value;
    const afterManual = unwrap(compileArtifacts(manualNoEvidence)).value;
    expect(afterManual.checklist.map((c) => c.itemId)).not.toContain(budgetItem.id);
    expect(afterManual.brief).not.toContain("- Budget is INR 40,000");
    expect(afterManual.brief).toContain("Pending client confirmation (resolved without client evidence)");
    expect(afterManual.brief).toContain("Budget set to INR 40,000 [awaiting client evidence]");
  });

  it("does NOT block a fixed budget linked only to an open 'missing' inclusion decision", () => {
    const text = "Need a restaurant website. Budget is INR 20,000.";
    const created = unwrap(
      createProjectState({
        projectId: "proj_fixed",
        source: src("s1", "initial", text),
        draft: {
          projectTitle: "Restaurant Site",
          items: [
            {
              tempId: "i1",
              title: "Budget is INR 20,000",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["Budget is INR 20,000."],
              linkedDecisionTempIds: ["d1"],
            },
          ],
          decisions: [
            {
              tempId: "d1",
              title: "Tax inclusion",
              question: "Does the budget include GST?",
              linkedItemTempIds: ["i1"],
              evidenceQuotes: ["Budget is INR 20,000."],
              origin: "missing",
              impact: "effort-shaping",
              options: [],
            },
          ],
          dependencies: [],
          recommendations: [],
        },
        now: NOW,
      })
    ).value;

    const reviewed = unwrap(
      updateItemManually({
        project: created,
        itemId: created.items[0]!.id,
        patch: { reviewStatus: "reviewed" },
        now: NOW,
        revisionId: "rev_r",
      })
    ).value;

    const artifacts = unwrap(compileArtifacts(reviewed)).value;
    expect(artifacts.checklist.map((c) => c.itemId)).toContain(created.items[0]!.id);
  });
});

describe("E7.1 — resolved ordering-method detection (H9 replay)", () => {
  const makeSite = (itemTitle: string, commitment: "confirmed" | "tentative" | "excluded" = "confirmed"): ProjectState =>
    unwrap(
      createProjectState({
        projectId: "proj_order",
        source: src("s1", "initial", `Need a website with online booking. ${itemTitle}.`),
        draft: {
          projectTitle: "Order Site",
          items: [
            {
              tempId: "i1",
              title: itemTitle,
              description: "",
              commitment,
              specStatus: "actionable",
              evidenceQuotes: [`${itemTitle}.`],
              linkedDecisionTempIds: [],
            },
          ],
          decisions: [],
          dependencies: [],
          recommendations: [],
        },
        now: NOW,
      })
    ).value;

  it("suppresses website.ordering_method when checkout, WhatsApp, or telephone ordering is confirmed", () => {
    for (const phrase of [
      "Bookings handled via online payment checkout",
      "Customers order via WhatsApp ordering",
      "Client will accept orders via WhatsApp (no online payment gateway)",
      "Telephone ordering enabled",
    ]) {
      const p = makeSite(phrase, "confirmed");
      const gapIds = detectGaps(p).map((g) => g.recordId);
      expect(gapIds, `Should suppress for: ${phrase}`).not.toContain("website.ordering_method");
    }
  });

  it("keeps website.ordering_method when method is excluded, tentative, or historical", () => {
    const baseText = "Need a restaurant website. Customers should be able to order food.";
    const excluded = unwrap(
      createProjectState({
        projectId: "p_ex",
        source: src("s1", "initial", `${baseText} No WhatsApp ordering.`),
        draft: {
          projectTitle: "Site",
          items: [
            {
              tempId: "i1",
              title: "Customers should be able to order food",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["Customers should be able to order food."],
              linkedDecisionTempIds: [],
            },
            {
              tempId: "i2",
              title: "WhatsApp ordering",
              description: "",
              commitment: "excluded",
              specStatus: "actionable",
              evidenceQuotes: ["No WhatsApp ordering."],
              linkedDecisionTempIds: [],
            },
          ],
          decisions: [],
          dependencies: [],
          recommendations: [],
        },
        now: NOW,
      })
    ).value;
    expect(detectGaps(excluded).map((g) => g.recordId)).toContain("website.ordering_method");

    const historical = unwrap(
      createProjectState({
        projectId: "p_hist",
        source: src("s1", "initial", `${baseText} Previously used WhatsApp ordering.`),
        draft: {
          projectTitle: "Site",
          items: [
            {
              tempId: "i1",
              title: "Previously used WhatsApp ordering",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["Previously used WhatsApp ordering."],
              linkedDecisionTempIds: [],
            },
          ],
          decisions: [],
          dependencies: [],
          recommendations: [],
        },
        now: NOW,
      })
    ).value;
    expect(detectGaps(historical).map((g) => g.recordId)).toContain("website.ordering_method");
  });
});

describe("E7.1 — atomic template wording & recommendation reconciliation (H7/H9 replay)", () => {
  it("flags stale payment-processing recommendation after online payment gateway exclusion without mutating record", () => {
    const project = unwrap(
      createProjectState({
        projectId: "proj_h7",
        source: src("s1", "initial", "Need an online store for handmade candles. Budget is USD 1,200. No online payment gateway."),
        draft: {
          projectTitle: "Candle Store",
          items: [
            {
              tempId: "i1",
              title: "Client will accept orders via WhatsApp (no online payment gateway)",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["No online payment gateway."],
              linkedDecisionTempIds: [],
            },
          ],
          decisions: [],
          dependencies: [],
          recommendations: [
            { title: "Add SSL and secure payment processing", description: "Use HTTPS and payment gateway.", category: "best-practice" },
            { title: "Include basic SEO setup", description: "Add meta tags.", category: "best-practice" },
          ],
        },
        now: NOW,
      })
    ).value;

    const compiled = unwrap(compileArtifacts(project));
    expect(compiled.warnings.some((w) => /payment processing/i.test(w))).toBe(true);
    expect(compiled.warnings.some((w) => /SEO/i.test(w))).toBe(false);
    expect(compiled.value.brief).toContain("Add SSL and secure payment processing (pending) [needs review against updated scope]");
    expect(compiled.value.brief).toContain("Include basic SEO setup (pending)");
    // Original recommendation record remains unmodified (no silent dismissal).
    expect(project.recommendations[0]!.status).toBe("pending");
  });

  it("flags stale gallery recommendation after Photo gallery is superseded", () => {
    const base = unwrap(
      createProjectState({
        projectId: "proj_h9",
        source: src("s1", "initial", "Need a hotel website with room listings and photo gallery."),
        draft: {
          projectTitle: "Hotel Site",
          items: [
            {
              tempId: "i1",
              title: "Photo gallery",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["photo gallery"],
              linkedDecisionTempIds: [],
            },
          ],
          decisions: [],
          dependencies: [],
          recommendations: [
            { title: "Content Management System", description: "Update room listings and gallery images easily.", category: "best-practice" },
          ],
        },
        now: NOW,
      })
    ).value;

    const superseded: ProjectState = {
      ...base,
      items: base.items.map((i) => ({ ...i, lifecycle: "superseded" })),
    };
    const compiled = unwrap(compileArtifacts(superseded));
    expect(compiled.warnings.some((w) => /photo gallery/i.test(w))).toBe(true);
    expect(compiled.value.brief).toContain("Content Management System (pending) [needs review against updated scope]");
  });

  it("preserves context-gated atomic coverage for licensing, resolution, concepts, and builder responsibilities", () => {
    const videoProj = unwrap(
      createProjectState({
        projectId: "p_vid_cov",
        source: src("s1", "initial", "Need video editing for a YouTube video with stock music in 4K."),
        draft: {
          projectTitle: "YouTube Video Edit",
          items: [
            {
              tempId: "i1",
              title: "YouTube video editing with stock music in 4K",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["video editing for a YouTube video with stock music in 4K"],
              linkedDecisionTempIds: [],
            },
          ],
          decisions: [],
          dependencies: [],
          recommendations: [],
        },
        now: NOW,
      })
    ).value;
    const videoIds = detectGaps(videoProj).map((g) => g.recordId);
    expect(videoIds).toContain("video.licensing_ownership");
    expect(videoIds).toContain("video.resolution");

    const logoProj = unwrap(
      createProjectState({
        projectId: "p_logo_cov",
        source: src("s1", "initial", "Need a logo and brand identity design."),
        draft: {
          projectTitle: "Logo Design",
          items: [
            {
              tempId: "i1",
              title: "Logo and brand identity design",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["logo and brand identity design"],
              linkedDecisionTempIds: [],
            },
          ],
          decisions: [],
          dependencies: [],
          recommendations: [],
        },
        now: NOW,
      })
    ).value;
    expect(detectGaps(logoProj).map((g) => g.recordId)).toContain("design.initial_concepts");

    const genProj = unwrap(
      createProjectState({
        projectId: "p_gen_cov",
        source: src("s1", "initial", "Need consulting assistance with internal process documentation."),
        draft: {
          projectTitle: "Process Docs",
          items: [
            {
              tempId: "i1",
              title: "Internal process documentation",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["internal process documentation"],
              linkedDecisionTempIds: [],
            },
          ],
          decisions: [],
          dependencies: [],
          recommendations: [],
        },
        now: NOW,
      })
    ).value;
    const genIds = detectGaps(genProj).map((g) => g.recordId);
    expect(genIds).toContain("general.responsibilities");
    expect(genIds).toContain("general.builder_responsibilities");
  });
});
