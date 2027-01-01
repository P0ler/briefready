import { describe, expect, it } from "vitest";
import type { ProjectState, Source } from "@/lib/contracts";
import {
  buildMissingDecisionsFromTemplates,
  detectGaps,
} from "@/lib/engine/gaps";
import { inferProjectDomain } from "@/lib/engine";

function makeProject(
  text: string,
  items: ProjectState["items"] = [],
  decisions: ProjectState["decisions"] = []
): ProjectState {
  const source: Source = {
    id: "s1",
    kind: "initial",
    text,
    createdAt: "2027-01-01T00:00:00.000Z",
    sequence: 1,
  };
  return {
    schemaVersion: 1,
    id: "p1",
    title: "Project",
    version: 1,
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
    sources: [source],
    items,
    decisions,
    dependencies: [],
    recommendations: [],
    revisions: [],
    reviewFlags: [],
  };
}

describe("E17.3 — Intelligent clarification and domain awareness", () => {
  it("ignores negated Hinglish and English video mentions and classifies static social/PDF work as design (V4-04 pattern)", () => {
    const v404 =
      "Hi bhai, Diwali hamper campaign ke liye 6 Instagram posts aur 1 WhatsApp catalog PDF chahiye. Colors warm maroon aur gold rakho. Reel editing abhi nahi chahiye, sirf static designs. Budget roughly 12,000 hai.";
    expect(inferProjectDomain(v404)).toBe("design");

    expect(
      inferProjectDomain("Need a logo and brand identity. No promo video needed.")
    ).toBe("design");
    expect(
      inferProjectDomain("Print-ready front/back labels and box sleeve for sampler trio.")
    ).toBe("design");
    expect(
      inferProjectDomain("Digital wedding invite and print layout for December wedding.")
    ).toBe("design");
  });

  it("handles mixed-domain briefs conservatively as general", () => {
    expect(
      inferProjectDomain("We need a marketing website plus a 60-second promo video.")
    ).toBe("general");
    expect(
      inferProjectDomain("We need consulting support and weekly team calls.")
    ).toBe("general");
  });

  it("emits design-appropriate templates for V4-04 and zero video templates", () => {
    const proj = makeProject(
      "Diwali hamper campaign ke liye 6 Instagram posts aur 1 WhatsApp catalog PDF chahiye. Reel editing abhi nahi chahiye, sirf static designs.",
      [
        {
          id: "i1",
          title: "Budget roughly 12,000",
          description: "",
          provenance: "client-quoted",
          commitment: "confirmed",
          specStatus: "under-specified",
          lifecycle: "active",
          reviewStatus: "reviewed",
          evidence: [
            { sourceId: "s1", quote: "6 Instagram posts", start: 33, end: 50 },
          ],
          linkedDecisionIds: [],
        },
      ]
    );
    const missing = buildMissingDecisionsFromTemplates(proj);
    expect(missing.some((d) => d.id.startsWith("video."))).toBe(false);
    expect(missing.some((d) => d.id === "design.deliverable_formats")).toBe(true);
    const budgetDec = missing.find((d) => d.id === "general.budget");
    expect(budgetDec?.title).toBe("Confirm approximate or flexible budget boundary");
  });

  it("suppresses general.deadline when a confirmed concrete English or Hinglish duration exists", () => {
    const proj = makeProject("Launch 15 din ke andar chahiye.", [
      {
        id: "i1",
        title: "Deadline is 15 din",
        description: "",
        provenance: "client-quoted",
        commitment: "confirmed",
        specStatus: "actionable",
        lifecycle: "active",
        reviewStatus: "reviewed",
        evidence: [
          { sourceId: "s1", quote: "15 din", start: 7, end: 13 },
        ],
        linkedDecisionIds: [],
      },
    ]);
    const missing = buildMissingDecisionsFromTemplates(proj);
    expect(missing.some((d) => d.id === "general.deadline")).toBe(false);
  });

  it("does not duplicate existing AI-generated decisions covering the same topic", () => {
    const proj = makeProject(
      "Need a promotional video edit with licensed music.",
      [],
      [
        {
          id: "dec_ai_1",
          title: "Music licensing ownership",
          question: "Who will hold the usage license for background music?",
          linkedItemIds: [],
          evidence: [],
          origin: "missing",
          impact: "quote-blocking",
          status: "open",
          options: [
            { id: "o1", label: "Client" },
            { id: "o2", label: "Editor" },
          ],
          answer: null,
        },
      ]
    );
    const missing = buildMissingDecisionsFromTemplates(proj);
    expect(missing.some((d) => d.id === "video.licensing_ownership")).toBe(false);
    // Legitimate unrelated video blocker is still preserved.
    expect(missing.some((d) => d.id === "video.footage_ownership")).toBe(true);
  });

  it("excludes open decisions linked exclusively to superseded items from detectGaps", () => {
    const proj = makeProject(
      "Need a simple website.",
      [
        {
          id: "i1",
          title: "Old feature",
          description: "",
          provenance: "client-quoted",
          commitment: "tentative",
          specStatus: "under-specified",
          lifecycle: "superseded",
          reviewStatus: "pending",
          evidence: [{ sourceId: "s1", quote: "simple website", start: 7, end: 21 }],
          linkedDecisionIds: ["d1"],
        },
      ],
      [
        {
          id: "d1",
          title: "Old feature detail",
          question: "How should the old feature behave?",
          linkedItemIds: ["i1"],
          evidence: [],
          origin: "missing",
          impact: "detail",
          status: "open",
          options: [
            { id: "o1", label: "Option A" },
            { id: "o2", label: "Option B" },
          ],
          answer: null,
        },
      ]
    );
    const gaps = detectGaps(proj);
    expect(gaps.some((g) => g.recordId === "d1")).toBe(false);
  });

  it("detects approximate budget qualifiers from linked evidence quote even when item title omits them (V4-04 pattern)", () => {
    const proj = makeProject(
      "Diwali hamper campaign. Budget roughly 12,000 hai.",
      [
        {
          id: "i1",
          title: "Budget is 12,000",
          description: "",
          provenance: "client-quoted",
          commitment: "confirmed",
          specStatus: "actionable",
          lifecycle: "active",
          reviewStatus: "reviewed",
          evidence: [
            { sourceId: "s1", quote: "Budget roughly 12,000 hai.", start: 23, end: 50 },
          ],
          linkedDecisionIds: [],
        },
      ]
    );
    const missing = buildMissingDecisionsFromTemplates(proj);
    const budgetDec = missing.find((d) => d.id === "general.budget");
    expect(budgetDec).toBeDefined();
    expect(budgetDec?.title).toBe("Confirm approximate or flexible budget boundary");
  });

  it("suppresses website.auth_roles when single-user login is confirmed and team roles are excluded (V4-09 pattern)", () => {
    const proj = makeProject(
      "Simple invoice web app. Single user login only, no team roles.",
      [
        {
          id: "i1",
          title: "Single user login",
          description: "",
          provenance: "client-quoted",
          commitment: "confirmed",
          specStatus: "actionable",
          lifecycle: "active",
          reviewStatus: "reviewed",
          evidence: [
            { sourceId: "s1", quote: "Single user login", start: 24, end: 41 },
          ],
          linkedDecisionIds: [],
        },
        {
          id: "i2",
          title: "No team roles",
          description: "",
          provenance: "client-quoted",
          commitment: "excluded",
          specStatus: "actionable",
          lifecycle: "active",
          reviewStatus: "reviewed",
          evidence: [
            { sourceId: "s1", quote: "no team roles", start: 48, end: 61 },
          ],
          linkedDecisionIds: [],
        },
      ]
    );
    const missing = buildMissingDecisionsFromTemplates(proj);
    expect(missing.some((d) => d.id === "website.auth_roles")).toBe(false);
  });
});
