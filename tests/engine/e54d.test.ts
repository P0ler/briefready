import { describe, expect, it } from "vitest";
import { ProjectStateSchema, type ProjectState, type Source } from "@/lib/contracts";
import {
  applyProposal,
  authorizeProposalPendingChanges,
  buildBuilderAuthorizationBinding,
  buildProposalFromReply,
  propagateDependencies,
  reopenDecision,
  resolveDecision,
  updateItemManually,
} from "@/lib/engine";
import {
  exportProjectToJson,
  importProjectFromJson,
} from "@/lib/storage";
import {
  RESTAURANT_PROJECT_STATE,
  SYNTHETIC_CREATED_AT,
  SYNTHETIC_REPLY_AT,
} from "../fixtures";

function makeConfirmedBudgetProject(): ProjectState {
  const budgetText = "Budget is INR 20,000.";
  const initText = `We need a restaurant website. ${budgetText}`;
  return {
    ...RESTAURANT_PROJECT_STATE,
    sources: [
      {
        id: "src_e54d_init",
        kind: "initial",
        text: initText,
        createdAt: SYNTHETIC_CREATED_AT,
      },
    ],
    items: [
      {
        id: "item_budget",
        title: budgetText,
        description: "",
        provenance: "client-quoted",
        commitment: "confirmed",
        specStatus: "actionable",
        lifecycle: "active",
        reviewStatus: "reviewed",
        evidence: [
          {
            sourceId: "src_e54d_init",
            quote: budgetText,
            start: initText.indexOf(budgetText),
            end: initText.indexOf(budgetText) + budgetText.length,
          },
        ],
        linkedDecisionIds: [],
      },
    ],
    decisions: [],
    dependencies: [],
    reviewFlags: [],
    revisions: [],
  };
}

describe("E5.4D: deferred scope changes & lifecycle ownership", () => {
  it("handles rejection, stale invalidation, duplicate prevention, and reopen-without-reversal", () => {
    const base = makeConfirmedBudgetProject();
    const replySource: Source = {
      id: "src_e54d_maybe",
      kind: "reply",
      text: "Maybe we could increase the budget to INR 25,000.",
      createdAt: SYNTHETIC_REPLY_AT,
    };

    const built = buildProposalFromReply({
      project: base,
      source: replySource,
      replyDraft: {
        summary: "Maybe bump budget",
        newItems: [],
        itemUpdates: [
          {
            targetItemId: "item_budget",
            title: "Budget is INR 25,000.",
            evidenceQuotes: ["Maybe we could increase the budget to INR 25,000"],
          },
        ],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_e54d_1",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const applied = applyProposal({
      project: base,
      proposal: built.value,
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_e54d_1",
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const pendingDec = applied.value.decisions.find((d) => d.pendingChange)!;
    expect(pendingDec.pendingChange?.status).toBe("pending");

    // Duplicate pending proposal is skipped
    const dupSource: Source = {
      id: "src_e54d_dup",
      kind: "reply",
      text: "Maybe we could increase the budget to INR 25,000.",
      createdAt: "2026-12-31T07:30:00.000Z",
    };
    const dup = buildProposalFromReply({
      project: applied.value,
      source: dupSource,
      replyDraft: {
        summary: "Duplicate maybe bump",
        newItems: [],
        itemUpdates: [
          {
            targetItemId: "item_budget",
            title: "Budget is INR 25,000.",
            evidenceQuotes: ["Maybe we could increase the budget to INR 25,000"],
          },
        ],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_e54d_dup",
    });
    expect(dup.ok).toBe(true);
    if (dup.ok) {
      expect(dup.value.changes.some((c) => c.type === "add_decision")).toBe(false);
    }

    // Rejection marks pendingChange rejected and leaves item intact
    const keepOpt = pendingDec.options.find((o) =>
      o.label.toLowerCase().includes("keep")
    )!;
    const rejected = resolveDecision({
      project: applied.value,
      decisionId: pendingDec.id,
      answer: { optionId: keepOpt.id, text: keepOpt.label, evidence: [] },
      now: "2026-12-31T08:00:00.000Z",
      revisionId: "rev_e54d_reject",
    });
    expect(rejected.ok).toBe(true);
    if (rejected.ok) {
      expect(
        rejected.value.decisions.find((d) => d.id === pendingDec.id)?.pendingChange?.status
      ).toBe("rejected");
      expect(
        rejected.value.items.find((i) => i.id === "item_budget")?.title
      ).toBe("Budget is INR 20,000.");
    }

    // Stale invalidation when target item changed manually before confirmation
    const manualEdit = updateItemManually({
      project: applied.value,
      itemId: "item_budget",
      patch: { title: "Budget revised to INR 22,000." },
      now: "2026-12-31T08:10:00.000Z",
      revisionId: "rev_e54d_manual",
    });
    expect(manualEdit.ok).toBe(true);
    if (!manualEdit.ok) return;

    const confirmText = "Yes, set budget to INR 25,000.";
    const withConfirm: ProjectState = {
      ...manualEdit.value,
      sources: [
        ...manualEdit.value.sources,
        {
          id: "src_e54d_conf",
          kind: "reply",
          text: confirmText,
          createdAt: "2026-12-31T08:20:00.000Z",
        },
      ],
    };
    const acceptOpt = pendingDec.options.find((o) =>
      o.label.toLowerCase().includes("apply")
    )!;
    const staleEvidence = [
      {
        sourceId: "src_e54d_conf",
        quote: confirmText,
        start: 0,
        end: confirmText.length,
      },
    ];
    const staleBinding = buildBuilderAuthorizationBinding({
      project: withConfirm,
      decisionId: pendingDec.id,
      evidence: staleEvidence,
      verifiedAt: "2026-12-31T08:20:00.000Z",
    });
    expect(staleBinding.ok).toBe(true);
    if (!staleBinding.ok) return;
    const staleConfirm = resolveDecision({
      project: withConfirm,
      decisionId: pendingDec.id,
      answer: {
        optionId: acceptOpt.id,
        text: confirmText,
        evidence: staleEvidence,
        authorizationBinding: staleBinding.value,
      },
      now: "2026-12-31T08:20:00.000Z",
      revisionId: "rev_e54d_stale",
    });
    expect(staleConfirm.ok).toBe(true);
    if (staleConfirm.ok) {
      expect(
        staleConfirm.value.decisions.find((d) => d.id === pendingDec.id)?.pendingChange?.status
      ).toBe("invalidated");
      expect(
        staleConfirm.value.items.find((i) => i.id === "item_budget")?.title
      ).toBe("Budget revised to INR 22,000.");
      expect(staleConfirm.warnings.some((w) => /invalidated/i.test(w))).toBe(true);
    }

    // Export/import round-trip preserves pendingChange
    const exported = exportProjectToJson(applied.value);
    expect(exported.ok).toBe(true);
    if (exported.ok) {
      const imported = importProjectFromJson(exported.value);
      expect(imported.ok).toBe(true);
      if (imported.ok) {
        expect(
          imported.value.project.decisions.find((d) => d.id === pendingDec.id)?.pendingChange
        ).toEqual(pendingDec.pendingChange);
      }
    }

    // Reopening after apply does not reverse the applied change
    const confirmOnly: ProjectState = {
      ...applied.value,
      sources: [
        ...applied.value.sources,
        {
          id: "src_e54d_ok",
          kind: "reply",
          text: confirmText,
          createdAt: "2026-12-31T08:30:00.000Z",
        },
      ],
    };
    const okEvidence = [
      {
        sourceId: "src_e54d_ok",
        quote: confirmText,
        start: 0,
        end: confirmText.length,
      },
    ];
    const okBinding = buildBuilderAuthorizationBinding({
      project: confirmOnly,
      decisionId: pendingDec.id,
      evidence: okEvidence,
      verifiedAt: "2026-12-31T08:30:00.000Z",
    });
    expect(okBinding.ok).toBe(true);
    if (!okBinding.ok) return;
    const confirmed = resolveDecision({
      project: confirmOnly,
      decisionId: pendingDec.id,
      answer: {
        optionId: acceptOpt.id,
        text: confirmText,
        evidence: okEvidence,
        authorizationBinding: okBinding.value,
      },
      now: "2026-12-31T08:30:00.000Z",
      revisionId: "rev_e54d_ok",
    });
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    expect(
      confirmed.value.items.find((i) => i.id === "item_budget")?.title
    ).toBe("Budget is INR 25,000.");

    const reopened = reopenDecision({
      project: confirmed.value,
      decisionId: pendingDec.id,
      now: "2026-12-31T09:00:00.000Z",
      revisionId: "rev_e54d_reopen",
    });
    expect(reopened.ok).toBe(true);
    if (reopened.ok) {
      expect(
        reopened.value.items.find((i) => i.id === "item_budget")?.title
      ).toBe("Budget is INR 25,000.");
    }
  });

  it("never reactivates a rule-governed item marked deactivationOrigin: manual and records dependency origin", () => {
    const manualPaused: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      items: RESTAURANT_PROJECT_STATE.items.map((item) =>
        item.id === "item_ordering_gateway"
          ? {
              ...item,
              lifecycle: "inactive" as const,
              deactivationOrigin: "manual" as const,
            }
          : item
      ),
      decisions: RESTAURANT_PROJECT_STATE.decisions.map((d) =>
        d.id === "dec_ordering_method"
          ? {
              ...d,
              status: "resolved" as const,
              answer: {
                optionId: "opt_online_pay",
                text: "Online payment checkout",
                evidence: [],
              },
            }
          : d
      ),
    };

    const propagated = propagateDependencies(manualPaused);
    expect(propagated.ok).toBe(true);
    if (!propagated.ok) return;
    const gw = propagated.value.items.find((i) => i.id === "item_ordering_gateway")!;
    expect(gw.lifecycle).toBe("inactive");
    expect(gw.deactivationOrigin).toBe("manual");

    // Existing fixture without optional fields remains valid under schemaVersion 1
    expect(ProjectStateSchema.safeParse(RESTAURANT_PROJECT_STATE).success).toBe(true);

    // Dependency-driven deactivation records deactivationOrigin: "dependency"
    const depInactive = propagateDependencies(RESTAURANT_PROJECT_STATE);
    expect(depInactive.ok).toBe(true);
    if (!depInactive.ok) return;
    expect(
      depInactive.value.items.find((i) => i.id === "item_ordering_gateway")
        ?.deactivationOrigin
    ).toBe("dependency");
  });

  it("completes the full reply-to-reply deferred revision workflow via buildProposalFromReply and applyProposal", () => {
    const base = makeConfirmedBudgetProject();
    const maybeSource: Source = {
      id: "src_full_maybe",
      kind: "reply",
      text: "Maybe increase the budget to INR 25,000.",
      createdAt: SYNTHETIC_REPLY_AT,
    };

    const prop1 = buildProposalFromReply({
      project: base,
      source: maybeSource,
      replyDraft: {
        summary: "Maybe bump budget",
        newItems: [],
        itemUpdates: [
          {
            targetItemId: "item_budget",
            title: "Budget is INR 25,000.",
            evidenceQuotes: ["Maybe increase the budget to INR 25,000"],
          },
        ],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_full_1",
    });
    expect(prop1.ok).toBe(true);
    if (!prop1.ok) return;

    const after1 = applyProposal({
      project: base,
      proposal: prop1.value,
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_full_1",
    });
    expect(after1.ok).toBe(true);
    if (!after1.ok) return;

    const pendingDec = after1.value.decisions.find((d) => d.pendingChange)!;
    const acceptOptId = pendingDec.pendingChange!.acceptOptionId;

    // Reusing the original uncertain proposal evidence must be rejected
    const reuseAttempt = resolveDecision({
      project: after1.value,
      decisionId: pendingDec.id,
      answer: {
        optionId: acceptOptId,
        text: "Confirm using old uncertain quote",
        evidence: pendingDec.pendingChange!.proposalEvidence,
      },
      now: "2026-12-31T08:00:00.000Z",
      revisionId: "rev_reuse_bad",
    });
    expect(reuseAttempt.ok).toBe(false);
    if (!reuseAttempt.ok) expect(reuseAttempt.error.code).toBe("EVIDENCE_NOT_FOUND");

    // Custom/partial answer must NOT mark pendingChange as rejected
    const partialAnswer = resolveDecision({
      project: after1.value,
      decisionId: pendingDec.id,
      answer: {
        optionId: null,
        text: "Need to check with co-founder first",
        evidence: [],
      },
      now: "2026-12-31T08:05:00.000Z",
      revisionId: "rev_partial",
    });
    expect(partialAnswer.ok).toBe(true);
    if (partialAnswer.ok) {
      expect(
        partialAnswer.value.decisions.find((d) => d.id === pendingDec.id)
          ?.pendingChange?.status
      ).toBe("pending");
    }

    // Subsequent definitive client reply completes the deferred change via buildProposalFromReply + applyProposal
    const confirmSource: Source = {
      id: "src_full_confirm",
      kind: "reply",
      text: "Yes, increase the budget to INR 25,000.",
      createdAt: "2026-12-31T09:00:00.000Z",
    };
    const prop2 = buildProposalFromReply({
      project: after1.value,
      source: confirmSource,
      replyDraft: {
        summary: "Confirmed budget increase",
        newItems: [],
        itemUpdates: [],
        decisionResolutions: [
          {
            targetDecisionId: pendingDec.id,
            selectedOptionId: acceptOptId,
            customAnswerText: "Yes, increase the budget to INR 25,000.",
            evidenceQuotes: ["Yes, increase the budget to INR 25,000"],
          },
        ],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_full_2",
    });
    expect(prop2.ok).toBe(true);
    if (!prop2.ok) return;

    const prop2Auth = authorizeProposalPendingChanges({
      project: after1.value,
      proposal: prop2.value,
      decisionIds: [pendingDec.id],
      verifiedAt: "2026-12-31T09:00:00.000Z",
    });
    expect(prop2Auth.ok).toBe(true);
    if (!prop2Auth.ok) return;
    const after2 = applyProposal({
      project: after1.value,
      proposal: prop2Auth.value,
      now: "2026-12-31T09:00:00.000Z",
      revisionId: "rev_full_2",
    });
    expect(after2.ok).toBe(true);
    if (!after2.ok) return;

    expect(after2.value.sources).toHaveLength(3);
    expect(
      after2.value.items.find((i) => i.id === "item_budget")?.title
    ).toBe("Budget is INR 25,000.");
    expect(
      after2.value.decisions.find((d) => d.id === pendingDec.id)?.pendingChange
        ?.status
    ).toBe("applied");
    expect(
      after2.value.decisions.find((d) => d.id === pendingDec.id)?.status
    ).toBe("resolved");
  });
});
