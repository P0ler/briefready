import { describe, expect, it } from "vitest";
import type { ReplyDraft, Source } from "@/lib/contracts";
import {
  applyProposal,
  authorizeProposalPendingChanges,
  buildProposalFromReply,
  clearConditionalScope,
  compileArtifacts,
  createProjectState,
  updateItemManually,
} from "@/lib/engine";
import { detectContextualSignals } from "@/lib/engine/shared";

const NOW = "2026-12-31T17:10:00.000Z";
const src = (id: string, kind: Source["kind"], text: string): Source => ({
  id,
  kind,
  text,
  createdAt: NOW,
});
const emptyReply: ReplyDraft = {
  summary: "s",
  newItems: [],
  itemUpdates: [],
  decisionResolutions: [],
  newDecisions: [],
  newRecommendations: [],
};

function unwrap<T>(
  r: { ok: true; value: T; warnings: string[] } | { ok: false; error: { message: string } }
) {
  if (!r.ok) throw new Error(r.error.message);
  return { value: r.value, warnings: r.warnings };
}

describe("E10.5B — bounded Hinglish safety pass", () => {
  it("blocks Hinglish uncertainty and deferral on pending budget revision while allowing 'Haan, kar do.'", () => {
    const base = unwrap(
      createProjectState({
        projectId: "proj_hi_budget",
        now: NOW,
        source: src("s0", "initial", "Build a website. Budget is 20000 rupees."),
        draft: {
          projectTitle: "Site",
          decisions: [],
          dependencies: [],
          recommendations: [],
          items: [
            {
              tempId: "i1",
              title: "Budget is 20000 rupees",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["Budget is 20000 rupees."],
              linkedDecisionTempIds: [],
            },
          ],
        },
      })
    ).value;

    const p1 = unwrap(
      buildProposalFromReply({
        project: base,
        proposalId: "pr1",
        source: src("s1", "reply", "Maybe make it 30000 rupees."),
        replyDraft: {
          ...emptyReply,
          itemUpdates: [
            {
              targetItemId: base.items[0]!.id,
              title: "Budget is 30000 rupees",
              evidenceQuotes: ["Maybe make it 30000 rupees."],
            },
          ],
        },
      })
    ).value;
    const held = unwrap(
      applyProposal({ project: base, proposal: p1, now: NOW, revisionId: "r1" })
    ).value;
    const dec = held.decisions.find((d) => d.pendingChange?.status === "pending")!;
    const acceptId = dec.pendingChange!.acceptOptionId;

    // Qualified / uncertain / deferred Hinglish replies must keep pendingChange open
    for (const phrase of [
      "Shayad haan, dekhte hain.",
      "Haan, par abhi nahi.",
      "Haan, baad mein karenge.",
      "Haan, agle mahine.",
    ]) {
      const prop = unwrap(
        buildProposalFromReply({
          project: held,
          proposalId: "pr_block",
          source: src("s2", "reply", phrase),
          replyDraft: {
            ...emptyReply,
            decisionResolutions: [
              {
                targetDecisionId: dec.id,
                selectedOptionId: acceptId,
                customAnswerText: null,
                evidenceQuotes: [phrase],
              },
            ],
          },
        })
      );
      const next = unwrap(
        applyProposal({ project: held, proposal: prop.value, now: NOW, revisionId: "r2" })
      ).value;
      expect(next.decisions.find((d) => d.id === dec.id)?.pendingChange?.status, phrase).toBe("pending");
      expect(next.items.find((i) => i.id === base.items[0]!.id)?.title, phrase).toBe("Budget is 20000 rupees");
      expect(prop.warnings.length, phrase).toBeGreaterThan(0);
    }

    // Definitive Hinglish confirmation ("Haan, kar do.") must apply cleanly
    const yesProp = unwrap(
      buildProposalFromReply({
        project: held,
        proposalId: "pr_yes",
        source: src("s3", "reply", "Haan, kar do."),
        replyDraft: {
          ...emptyReply,
          decisionResolutions: [
            {
              targetDecisionId: dec.id,
              selectedOptionId: acceptId,
              customAnswerText: null,
              evidenceQuotes: ["Haan, kar do."],
            },
          ],
        },
      })
    ).value;
    const yesAuth = unwrap(
      authorizeProposalPendingChanges({
        project: held,
        proposal: yesProp,
        decisionIds: [dec.id],
        verifiedAt: NOW,
      })
    ).value;
    const applied = unwrap(
      applyProposal({ project: held, proposal: yesAuth, now: NOW, revisionId: "r3" })
    ).value;
    expect(applied.decisions.find((d) => d.id === dec.id)?.pendingChange?.status).toBe("applied");
    expect(applied.items.find((i) => i.id === base.items[0]!.id)?.title).toBe("Budget is 30000 rupees");
  });

  it("blocks Hinglish uncertain and conditional items from agreed checklist even after review", () => {
    const cases = [
      { text: "Shayad baad mein blog chahiye.", title: "Blog" },
      { text: "Agar sales achhi rahi toh online ordering add kar dena.", title: "Online ordering" },
    ];
    for (const c of cases) {
      const created = unwrap(
        createProjectState({
          projectId: "proj_hi_gate",
          now: NOW,
          source: src("s0", "initial", c.text),
          draft: {
            projectTitle: "Test",
            decisions: [],
            dependencies: [],
            recommendations: [],
            items: [
              {
                tempId: "i1",
                title: c.title,
                description: "",
                commitment: "confirmed",
                specStatus: "actionable",
                evidenceQuotes: [c.text],
                linkedDecisionTempIds: [],
              },
            ],
          },
        })
      );
      expect(created.warnings.length, c.text).toBeGreaterThan(0);
      const rev = unwrap(
        updateItemManually({
          project: created.value,
          itemId: created.value.items[0]!.id,
          patch: { reviewStatus: "reviewed" },
          now: NOW,
          revisionId: "r1",
        })
      ).value;
      expect(unwrap(compileArtifacts(rev)).value.checklist, c.text).toHaveLength(0);
    }
  });

  it("avoids English false positives on ambiguous words (mat, agar)", () => {
    expect(detectContextualSignals("Add a yoga mat product page.")).toEqual([]);
    expect(detectContextualSignals("List agar agar powder in the catalog.")).toEqual([]);
    expect(detectContextualSignals("Online payment mat add karo.").some((s) => s.kind === "negation")).toBe(true);
    expect(detectContextualSignals("Agar budget hua toh blog add karo.").some((s) => s.kind === "conditional")).toBe(true);
  });

  it("does not contaminate unrelated requirements, preserves approximate budgets, and allows subsequent confirmation recovery", () => {
    const text = "Build a contact form. Budget around 5000 rupees. Shayad baad mein blog chahiye.";
    const created = unwrap(
      createProjectState({
        projectId: "proj_hi_iso",
        now: NOW,
        source: src("s0", "initial", text),
        draft: {
          projectTitle: "Test",
          decisions: [],
          dependencies: [],
          recommendations: [],
          items: [
            {
              tempId: "i_form",
              title: "Contact form",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["Build a contact form."],
              linkedDecisionTempIds: [],
            },
            {
              tempId: "i_budget",
              title: "Budget is around 5000 rupees",
              description: "",
              commitment: "confirmed",
              specStatus: "under-specified",
              evidenceQuotes: ["Budget around 5000 rupees."],
              linkedDecisionTempIds: [],
            },
            {
              tempId: "i_blog",
              title: "Blog",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["Shayad baad mein blog chahiye."],
              linkedDecisionTempIds: [],
            },
          ],
        },
      })
    ).value;

    let cur = created;
    for (const item of cur.items) {
      cur = unwrap(
        updateItemManually({
          project: cur,
          itemId: item.id,
          patch: { reviewStatus: "reviewed" },
          now: NOW,
          revisionId: `rev_${item.id}`,
        })
      ).value;
    }

    const arts = unwrap(compileArtifacts(cur)).value;
    const checklistTexts = arts.checklist.map((c) => c.text);
    // Unrelated confirmed item is NOT contaminated by nearby Hinglish uncertainty
    expect(checklistTexts).toContain("Contact form");
    // Approximate budget stays labeled as needing detail rather than exact
    expect(checklistTexts.some((t) => t.includes("Budget is around 5000 rupees") && t.includes("To be confirmed"))).toBe(true);
    // Uncertain Hinglish item stays gated out of agreed scope
    expect(checklistTexts).not.toContain("Blog");

    // Subsequent definitive confirmation releases previously held item into agreed scope
    const blogItem = cur.items.find((i) => i.title === "Blog")!;
    const pYes = unwrap(
      buildProposalFromReply({
        project: cur,
        proposalId: "pr_blog_yes",
        source: src("s1", "reply", "Haan, blog chahiye, confirm karo."),
        replyDraft: {
          ...emptyReply,
          itemUpdates: [
            {
              targetItemId: blogItem.id,
              title: "Blog",
              description: "Confirmed for v1.",
              evidenceQuotes: ["Haan, blog chahiye, confirm karo."],
            },
          ],
        },
      })
    ).value;
    const recovered = unwrap(
      applyProposal({ project: cur, proposal: pYes, now: NOW, revisionId: "rev_blog_yes" })
    ).value;
    const reviewedAgain = unwrap(
      updateItemManually({
        project: recovered,
        itemId: blogItem.id,
        patch: { reviewStatus: "reviewed" },
        now: NOW,
        revisionId: "rev_blog_rev",
      })
    ).value;
    // Unlinked prose + ordinary review alone stays held under E12.1C.
    expect(unwrap(compileArtifacts(reviewedAgain)).value.checklist.map((c) => c.text)).not.toContain("Blog");
    const updatedBlog = reviewedAgain.items.find((i) => i.id === blogItem.id)!;
    const cleared = unwrap(
      clearConditionalScope({
        project: reviewedAgain,
        itemId: blogItem.id,
        evidence: [updatedBlog.evidence[updatedBlog.evidence.length - 1]!],
        now: NOW,
        revisionId: "rev_blog_clr",
      })
    ).value;
    expect(unwrap(compileArtifacts(cleared)).value.checklist.some((c) => c.text.startsWith("Blog"))).toBe(true);
  });
});
