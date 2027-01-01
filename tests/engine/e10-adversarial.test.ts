import { describe, expect, it } from "vitest";
import type { ProjectState, ReplyDraft, Source } from "@/lib/contracts";
import {
  applyProposal,
  authorizeProposalPendingChanges,
  buildProposalFromReply,
  clearConditionalScope,
  compileArtifacts,
  createProjectState,
  resolveDecision,
  updateItemManually,
  validateProposal,
} from "@/lib/engine";
import { exportProjectToJson, importProjectFromJson } from "@/lib/storage";

const NOW = "2026-12-31T16:45:00.000Z";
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

function makePendingBudgetProject(): { state: ProjectState; itemId: string; decisionId: string; acceptId: string } {
  const s0 = unwrap(
    createProjectState({
      projectId: "proj_e10_budget",
      now: NOW,
      source: src("s0", "initial", "Need a website. Budget is INR 20,000."),
      draft: {
        projectTitle: "Site",
        decisions: [],
        dependencies: [],
        recommendations: [],
        items: [
          {
            tempId: "i1",
            title: "Budget is INR 20,000",
            description: "",
            commitment: "confirmed",
            specStatus: "actionable",
            evidenceQuotes: ["Budget is INR 20,000."],
            linkedDecisionTempIds: [],
          },
        ],
      },
    })
  ).value;

  const reviewed = unwrap(
    updateItemManually({
      project: s0,
      itemId: s0.items[0]!.id,
      patch: { reviewStatus: "reviewed" },
      now: NOW,
      revisionId: "r0",
    })
  ).value;

  const itemId = reviewed.items[0]!.id;
  const p1 = unwrap(
    buildProposalFromReply({
      project: reviewed,
      proposalId: "pr1",
      source: src("s1", "reply", "Maybe increase budget to INR 30,000."),
      replyDraft: {
        ...emptyReply,
        itemUpdates: [
          {
            targetItemId: itemId,
            title: "Budget is INR 30,000",
            evidenceQuotes: ["Maybe increase budget to INR 30,000."],
          },
        ],
      },
    })
  ).value;
  const s1 = unwrap(
    applyProposal({ project: reviewed, proposal: p1, now: NOW, revisionId: "r1" })
  ).value;
  const dec = s1.decisions.find((d) => d.pendingChange?.status === "pending")!;
  return { state: s1, itemId, decisionId: dec.id, acceptId: dec.pendingChange!.acceptOptionId };
}

describe("E10.2 — unified deferred-change authorization", () => {
  it("blocks qualified, conditional, negated, and deferred acceptances via buildProposalFromReply", () => {
    const { state, itemId, decisionId, acceptId } = makePendingBudgetProject();
    for (const phrase of [
      "Yes, but not now.",
      "Yes, next quarter.",
      "Yes, after launch.",
      "Yes, only if revenue doubles.",
      "Yes, hold off for now.",
    ]) {
      const prop = unwrap(
        buildProposalFromReply({
          project: state,
          proposalId: "pr_block",
          source: src("s2", "reply", phrase),
          replyDraft: {
            ...emptyReply,
            decisionResolutions: [
              {
                targetDecisionId: decisionId,
                selectedOptionId: acceptId,
                customAnswerText: null,
                evidenceQuotes: [phrase],
              },
            ],
          },
        })
      );
      const next = unwrap(
        applyProposal({ project: state, proposal: prop.value, now: NOW, revisionId: "r2" })
      ).value;
      expect(next.decisions.find((d) => d.id === decisionId)?.pendingChange?.status, phrase).toBe("pending");
      expect(next.items.find((i) => i.id === itemId)?.title, phrase).toBe("Budget is INR 20,000");
      expect(prop.warnings.length, phrase).toBeGreaterThan(0);
    }
  });

  it("blocks qualified acceptance and historical evidence via direct resolveDecision, then allows definitive confirmation once", () => {
    const { state, itemId, decisionId, acceptId } = makePendingBudgetProject();

    // Historical pre-pending evidence rejected
    const hist = resolveDecision({
      project: state,
      decisionId,
      now: NOW,
      revisionId: "r_hist",
      answer: { optionId: acceptId, text: "Yes, confirmed.", evidence: [{ sourceId: "s0", quote: "Need", start: 0, end: 4 }] },
    });
    expect(hist.ok).toBe(false);

    // Qualified direct answer rejected
    const qualified = resolveDecision({
      project: state,
      decisionId,
      now: NOW,
      revisionId: "r_qual",
      answer: { optionId: acceptId, text: "Yes, but not now.", evidence: [{ sourceId: "s1", quote: "Maybe", start: 0, end: 5 }] },
    });
    expect(qualified.ok).toBe(false);

    // Subsequent definitive confirmation applies ONCE cleanly (even with concrete delivery date)
    const confirmText = "Yes, increase the budget to INR 30,000 by March 15.";
    const p2 = unwrap(
      buildProposalFromReply({
        project: state,
        proposalId: "pr_yes",
        source: src("s2", "reply", confirmText),
        replyDraft: {
          ...emptyReply,
          decisionResolutions: [
            {
              targetDecisionId: decisionId,
              selectedOptionId: acceptId,
              customAnswerText: null,
              evidenceQuotes: [confirmText],
            },
          ],
        },
      })
    ).value;
    const p2Auth = unwrap(
      authorizeProposalPendingChanges({
        project: state,
        proposal: p2,
        decisionIds: [decisionId],
        verifiedAt: NOW,
      })
    ).value;
    const s2 = unwrap(
      applyProposal({ project: state, proposal: p2Auth, now: NOW, revisionId: "r2" })
    ).value;
    expect(s2.decisions.find((d) => d.id === decisionId)?.pendingChange?.status).toBe("applied");
    expect(s2.items.find((i) => i.id === itemId)?.title).toBe("Budget is INR 30,000");

    // Repeated confirmation must be rejected (no duplicate application)
    const repeat = resolveDecision({
      project: s2,
      decisionId,
      now: NOW,
      revisionId: "r_repeat",
      answer: { optionId: acceptId, text: "Yes, confirmed again.", evidence: [{ sourceId: "s2", quote: confirmText, start: 0, end: confirmText.length }] },
    });
    expect(repeat.ok).toBe(true);
    if (repeat.ok) {
      expect(repeat.value.decisions.find((d) => d.id === decisionId)?.pendingChange?.status).toBe("applied");
    }

    // JSON round-trip preserves state integrity
    const exported = exportProjectToJson(s2);
    expect(exported.ok).toBe(true);
    if (exported.ok) {
      const reimported = importProjectFromJson(exported.value);
      expect(reimported.ok).toBe(true);
      if (reimported.ok) {
        expect(reimported.value.project.decisions.find((d) => d.id === decisionId)?.pendingChange?.status).toBe("applied");
      }
    }
  });

  it("rejects isolated Yes in qualified reply and blocks manually constructed ChangeProposal bypass", () => {
    const { state, decisionId, acceptId } = makePendingBudgetProject();
    const dec = state.decisions.find((d) => d.id === decisionId)!;

    // Isolated "Yes" inside "Yes, but not now." stays blocked via surrounding context check
    const isoProp = unwrap(
      buildProposalFromReply({
        project: state,
        proposalId: "pr_iso",
        source: src("s_iso", "reply", "Yes, but not now."),
        replyDraft: {
          ...emptyReply,
          decisionResolutions: [
            {
              targetDecisionId: decisionId,
              selectedOptionId: acceptId,
              customAnswerText: null,
              evidenceQuotes: ["Yes"],
            },
          ],
        },
      })
    );
    const isoNext = unwrap(
      applyProposal({ project: state, proposal: isoProp.value, now: NOW, revisionId: "r_iso" })
    ).value;
    expect(isoNext.decisions.find((d) => d.id === decisionId)?.pendingChange?.status).toBe("pending");

    // Direct validateProposal / applyProposal bypass attempt with qualified quote is rejected
    const bypass = validateProposal({
      project: state,
      proposal: {
        id: "prop_bypass",
        projectId: state.id,
        baseVersion: state.version,
        source: src("s_bypass", "reply", "Yes, but not now."),
        reviewFlags: [],
        changes: [
          {
            type: "resolve_decision",
            decisionId,
            previousStatus: dec.status,
            nextStatus: "resolved",
            previousAnswer: null,
            nextAnswer: { optionId: acceptId, text: "Accept", evidence: [{ sourceId: "s_bypass", quote: "Yes", start: 0, end: 3 }] },
          },
          {
            type: "update_decision",
            decisionId,
            previous: { pendingChange: dec.pendingChange },
            next: { pendingChange: { ...dec.pendingChange!, status: "applied", confirmationEvidence: [{ sourceId: "s_bypass", quote: "Yes", start: 0, end: 3 }] } },
          },
        ],
      },
    });
    expect(bypass.ok).toBe(false);
  });
});

describe("E10.2 — evidence adequacy safeguard", () => {
  it("blocks meaningless single-letter, stopword, and mid-word evidence even after review, while preserving short technical terms and short reply answers", () => {
    const text = "I need a bakery website with SEO and 4K hero banner.";
    const created = unwrap(
      createProjectState({
        projectId: "proj_e10_ev",
        now: NOW,
        source: src("s0", "initial", text),
        draft: {
          projectTitle: "Bakery",
          decisions: [
            {
              tempId: "d1",
              title: "Confirm launch",
              question: "Ready to start?",
              linkedItemTempIds: [],
              evidenceQuotes: ["bakery website"],
              origin: "missing",
              impact: "detail",
              options: [{ tempId: "o1", label: "Yes" }, { tempId: "o2", label: "No" }],
            },
          ],
          dependencies: [],
          recommendations: [],
          items: [
            {
              tempId: "bad_a",
              title: "Mobile app for iOS and Android",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["a"],
              linkedDecisionTempIds: [],
            },
            {
              tempId: "good_seo",
              title: "SEO optimization",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["SEO"],
              linkedDecisionTempIds: [],
            },
            {
              tempId: "good_4k",
              title: "4K hero banner",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["4K"],
              linkedDecisionTempIds: [],
            },
          ],
        },
      })
    );

    expect(created.warnings.some((w) => w.includes("Mobile app for iOS and Android"))).toBe(true);

    // Review all 3 items
    let cur = created.value;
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
    expect(checklistTexts).not.toContain("Mobile app for iOS and Android");
    expect(checklistTexts).toContain("SEO optimization");
    expect(checklistTexts).toContain("4K hero banner");
    expect(arts.brief).toContain("Pending adequate client evidence (not agreed)");

    // Short legitimate reply answer ("Yes") MUST still resolve an open question
    const dec = cur.decisions.find((d) => d.title === "Confirm launch")!;
    const prop = unwrap(
      buildProposalFromReply({
        project: cur,
        proposalId: "pr_short",
        source: src("s_yes", "reply", "Yes"),
        replyDraft: {
          ...emptyReply,
          decisionResolutions: [
            {
              targetDecisionId: dec.id,
              selectedOptionId: dec.options[0]!.id,
              customAnswerText: null,
              evidenceQuotes: ["Yes"],
            },
          ],
        },
      })
    ).value;
    const afterYes = unwrap(
      applyProposal({ project: cur, proposal: prop, now: NOW, revisionId: "rev_yes" })
    ).value;
    expect(afterYes.decisions.find((d) => d.id === dec.id)?.status).toBe("resolved");
  });
});

describe("E10.2 — conditional scope protection", () => {
  it("blocks scope-gating conditions after ordinary review while preserving behavioral/UX conditions", () => {
    const text = "If sales go well, add online ordering. Show an error message if login fails.";
    const created = unwrap(
      createProjectState({
        projectId: "proj_e10_cond",
        now: NOW,
        source: src("s0", "initial", text),
        draft: {
          projectTitle: "Shop",
          decisions: [],
          dependencies: [],
          recommendations: [],
          items: [
            {
              tempId: "i_gate",
              title: "Online ordering",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["If sales go well, add online ordering."],
              linkedDecisionTempIds: [],
            },
            {
              tempId: "i_ux",
              title: "Show an error message if login fails",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["Show an error message if login fails."],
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
    expect(checklistTexts).not.toContain("Online ordering");
    expect(checklistTexts).toContain("Show an error message if login fails");
    expect(arts.brief).toContain("Requirements with conditions (awaiting confirmation)");

    // Recovery: subsequent unconditional client confirmation releases it into agreed scope
    const gateItem = cur.items.find((i) => i.title === "Online ordering")!;
    const pConfirm = unwrap(
      buildProposalFromReply({
        project: cur,
        proposalId: "pr_confirm",
        source: src("s1", "reply", "Confirmed, add online ordering right away."),
        replyDraft: {
          ...emptyReply,
          itemUpdates: [
            {
              targetItemId: gateItem.id,
              title: "Online ordering",
              description: "Confirmed for v1 launch.",
              evidenceQuotes: ["Confirmed, add online ordering right away."],
            },
          ],
        },
      })
    ).value;
    const recovered = unwrap(
      applyProposal({ project: cur, proposal: pConfirm, now: NOW, revisionId: "rev_rec" })
    ).value;
    const reviewedAgain = unwrap(
      updateItemManually({
        project: recovered,
        itemId: gateItem.id,
        patch: { reviewStatus: "reviewed" },
        now: NOW,
        revisionId: "rev_rec_rev",
      })
    ).value;
    // Unlinked prose + ordinary review alone stays held under E12.1C.
    expect(unwrap(compileArtifacts(reviewedAgain)).value.checklist.map((c) => c.text)).not.toContain("Online ordering");
    const updatedGate = reviewedAgain.items.find((i) => i.id === gateItem.id)!;
    const cleared = unwrap(
      clearConditionalScope({
        project: reviewedAgain,
        itemId: gateItem.id,
        evidence: [updatedGate.evidence[updatedGate.evidence.length - 1]!],
        now: NOW,
        revisionId: "rev_rec_clr",
      })
    ).value;
    expect(unwrap(compileArtifacts(cleared)).value.checklist.some((c) => c.text.startsWith("Online ordering"))).toBe(true);
  });

  it("blocks trailing scope-gating conditions and keeps inadequate evidence blocked after JSON import", () => {
    const trailing = unwrap(
      createProjectState({
        projectId: "proj_e10_trailing",
        now: NOW,
        source: src("s0", "initial", "Add online ordering if sales go well."),
        draft: {
          projectTitle: "Shop",
          decisions: [],
          dependencies: [],
          recommendations: [],
          items: [
            {
              tempId: "i1",
              title: "Online ordering",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["Add online ordering if sales go well."],
              linkedDecisionTempIds: [],
            },
          ],
        },
      })
    ).value;
    const revT = unwrap(
      updateItemManually({ project: trailing, itemId: trailing.items[0]!.id, patch: { reviewStatus: "reviewed" }, now: NOW, revisionId: "r_t" })
    ).value;
    expect(unwrap(compileArtifacts(revT)).value.checklist).toHaveLength(0);

    // Inadequate evidence stays blocked after JSON export/import round-trip
    const bad = unwrap(
      createProjectState({
        projectId: "proj_e10_bad_json",
        now: NOW,
        source: src("s0", "initial", "Need a bakery website."),
        draft: {
          projectTitle: "Bakery",
          decisions: [],
          dependencies: [],
          recommendations: [],
          items: [
            {
              tempId: "i1",
              title: "Mobile app",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["a"],
              linkedDecisionTempIds: [],
            },
          ],
        },
      })
    ).value;
    const revB = unwrap(
      updateItemManually({ project: bad, itemId: bad.items[0]!.id, patch: { reviewStatus: "reviewed" }, now: NOW, revisionId: "r_b" })
    ).value;
    const exp = exportProjectToJson(revB);
    expect(exp.ok).toBe(true);
    if (exp.ok) {
      const reimp = importProjectFromJson(exp.value);
      expect(reimp.ok).toBe(true);
      if (reimp.ok) {
        expect(unwrap(compileArtifacts(reimp.value.project)).value.checklist).toHaveLength(0);
      }
    }
  });
});
