import { describe, expect, it } from "vitest";
import type { ChangeProposal, Decision, ProjectState, Source } from "@/lib/contracts";
import {
  applyProposal,
  buildProposalFromReply,
  compileArtifacts,
  detectGaps,
  inferProjectDomain,
  isConditionSatisfied,
  propagateDependencies,
  resolveDecision,
  updateItemManually,
  validateExtraction,
  validateProjectState,
  validateProposal,
  verifyEvidence,
} from "@/lib/engine";
import {
  RESTAURANT_PROJECT_STATE,
  RESTAURANT_REPLY_SOURCE,
  SYNTHETIC_CREATED_AT,
  SYNTHETIC_REPLY_AT,
} from "../fixtures";

const REPLY_2_AT = "2026-12-31T08:00:00.000Z";
const REPLY_3_AT = "2026-12-31T09:00:00.000Z";

describe("Adversarial: Evidence & semantic boundaries", () => {
  it("retains both occurrences and warns when an exact quote appears in contradictory contexts", () => {
    const source: Source = {
      id: "src_contra",
      kind: "initial",
      text: "We definitely need online booking for dine-in. Actually, do not build online booking for takeaway.",
      createdAt: SYNTHETIC_CREATED_AT,
    };

    const result = verifyEvidence(source, ["online booking"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.verified).toHaveLength(2);
    expect(result.value.unmatchedQuotes).toHaveLength(0);
    expect(result.warnings.some((w) => /conflicting/i.test(w))).toBe(true);
  });

  it("flags negated and retracted requirements containing valid verbatim quotes", () => {
    const source: Source = {
      id: "src_neg",
      kind: "reply",
      text: "Actually, never mind — no table booking form on the site.",
      createdAt: SYNTHETIC_REPLY_AT,
    };

    const result = validateExtraction(source, {
      projectTitle: "Negation Test",
      items: [
        {
          tempId: "t1",
          title: "Table booking form",
          description: "Booking form",
          commitment: "confirmed",
          specStatus: "under-specified",
          evidenceQuotes: ["table booking form"],
          linkedDecisionTempIds: [],
        },
      ],
      decisions: [],
      dependencies: [],
      recommendations: [],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const reasons = result.value.reviewFlags.map((f) => f.reason).join(" ");
    expect(reasons).toMatch(/retraction/i);
    expect(reasons).toMatch(/negation/i);
  });

  it("rejects fabricated evidence on add_decision proposals in validateProposal", () => {
    const badProposal: ChangeProposal = {
      id: "prop_bad_dec_ev",
      projectId: RESTAURANT_PROJECT_STATE.id,
      baseVersion: RESTAURANT_PROJECT_STATE.version,
      source: RESTAURANT_REPLY_SOURCE,
      changes: [
        {
          type: "add_decision",
          decision: {
            id: "dec_fabricated",
            title: "Fabricated decision",
            question: "Should we add drone delivery?",
            linkedItemIds: [],
            evidence: [
              {
                sourceId: RESTAURANT_REPLY_SOURCE.id,
                quote: "drone delivery guaranteed",
                start: 0,
                end: 25,
              },
            ],
            origin: "ambiguity",
            impact: "quote-blocking",
            status: "open",
            options: [],
            answer: null,
          },
        },
      ],
      reviewFlags: [],
    };

    const result = validateProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: badProposal,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("EVIDENCE_NOT_FOUND");
    }
  });

  it("rejects fabricated evidence on tentative update_item proposals in validateProposal", () => {
    const badProposal: ChangeProposal = {
      id: "prop_bad_item_ev",
      projectId: RESTAURANT_PROJECT_STATE.id,
      baseVersion: RESTAURANT_PROJECT_STATE.version,
      source: RESTAURANT_REPLY_SOURCE,
      changes: [
        {
          type: "update_item",
          itemId: "item_ordering_gateway",
          previous: { commitment: "tentative" },
          next: {
            commitment: "tentative",
            evidence: [
              {
                sourceId: RESTAURANT_REPLY_SOURCE.id,
                quote: "definitely build Stripe",
                start: 0,
                end: 23,
              },
            ],
          },
        },
      ],
      reviewFlags: [],
    };

    const result = validateProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: badProposal,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("EVIDENCE_NOT_FOUND");
    }
  });

  it("rejects fabricated evidence on validateProjectState even when offsets are structurally valid", () => {
    const badState: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      items: [
        {
          ...RESTAURANT_PROJECT_STATE.items[0]!,
          evidence: [
            {
              sourceId: RESTAURANT_PROJECT_STATE.sources[0]!.id,
              quote: "NOT IN SOURCE",
              start: 0,
              end: 13,
            },
          ],
        },
        ...RESTAURANT_PROJECT_STATE.items.slice(1),
      ],
    };

    const result = validateProjectState(badState);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("EVIDENCE_NOT_FOUND");
    }
  });
});

describe("Adversarial: ClarifyLoop multi-turn & atomicity", () => {
  it("handles successive replies, stale proposal rejection, and atomic failure without partial mutation", () => {
    // Turn 1: reply chooses WhatsApp ordering
    const turn1Built = buildProposalFromReply({
      project: RESTAURANT_PROJECT_STATE,
      source: RESTAURANT_REPLY_SOURCE,
      replyDraft: {
        summary: "Select WhatsApp ordering",
        newItems: [],
        itemUpdates: [],
        decisionResolutions: [
          {
            targetDecisionId: "dec_ordering_method",
            selectedOptionId: "opt_whatsapp",
            customAnswerText: null,
            evidenceQuotes: [
              "Let's go with WhatsApp ordering for now, no online payment",
            ],
          },
        ],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_t1",
    });
    expect(turn1Built.ok).toBe(true);
    if (!turn1Built.ok) return;

    const afterTurn1 = applyProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: turn1Built.value,
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_t1",
    });
    expect(afterTurn1.ok).toBe(true);
    if (!afterTurn1.ok) return;
    expect(afterTurn1.value.version).toBe(2);

    // Turn 2: stale proposal targeting v1 must be rejected
    const staleApply = applyProposal({
      project: afterTurn1.value,
      proposal: turn1Built.value,
      now: REPLY_2_AT,
      revisionId: "rev_stale",
    });
    expect(staleApply.ok).toBe(false);
    if (!staleApply.ok) expect(staleApply.error.code).toBe("STALE_VERSION");

    // Turn 3: multi-operation proposal where 1st op is valid and 2nd op is invalid -> atomic rollback
    const reply2: Source = {
      id: "src_reply_2",
      kind: "reply",
      text: "Add a contact map and use nonexistent option.",
      createdAt: REPLY_2_AT,
    };
    const mixedBadProposal: ChangeProposal = {
      id: "prop_mixed_bad",
      projectId: afterTurn1.value.id,
      baseVersion: afterTurn1.value.version,
      source: reply2,
      changes: [
        {
          type: "add_item",
          item: {
            id: "item_contact_map",
            title: "Contact map",
            description: "Embedded map",
            provenance: "client-quoted",
            commitment: "confirmed",
            specStatus: "under-specified",
            lifecycle: "active",
            reviewStatus: "pending",
            evidence: [
              {
                sourceId: "src_reply_2",
                quote: "Add a contact map",
                start: 0,
                end: 17,
              },
            ],
            linkedDecisionIds: [],
          },
        },
        {
          type: "resolve_decision",
          decisionId: "dec_ordering_method",
          previousStatus: "resolved",
          previousAnswer: afterTurn1.value.decisions.find(
            (d) => d.id === "dec_ordering_method"
          )!.answer,
          nextStatus: "resolved",
          nextAnswer: {
            optionId: "opt_does_not_exist",
            text: "Bad option",
            evidence: [
              {
                sourceId: "src_reply_2",
                quote: "use nonexistent option",
                start: 22,
                end: 44,
              },
            ],
          },
        },
      ],
      reviewFlags: [],
    };

    const snapshot = structuredClone(afterTurn1.value);
    const mixedResult = applyProposal({
      project: afterTurn1.value,
      proposal: mixedBadProposal,
      now: REPLY_2_AT,
      revisionId: "rev_mixed_bad",
    });
    expect(mixedResult.ok).toBe(false);
    expect(afterTurn1.value).toEqual(snapshot);
    expect(afterTurn1.value.items.some((i) => i.id === "item_contact_map")).toBe(false);
  });

  it("supports withdrawal followed by explicit reinstatement as a new active item while preserving superseded history", () => {
    const dropSource: Source = {
      id: "src_drop_booking",
      kind: "reply",
      text: "Skip the table booking form.",
      createdAt: SYNTHETIC_REPLY_AT,
    };
    const dropProp = buildProposalFromReply({
      project: RESTAURANT_PROJECT_STATE,
      source: dropSource,
      replyDraft: {
        summary: "Drop table booking",
        newItems: [],
        itemUpdates: [
          {
            targetItemId: "item_booking",
            supersede: true,
            evidenceQuotes: ["Skip the table booking form"],
          },
        ],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_drop_1",
    });
    expect(dropProp.ok).toBe(true);
    if (!dropProp.ok) return;

    const afterDrop = applyProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: dropProp.value,
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_drop_1",
    });
    expect(afterDrop.ok).toBe(true);
    if (!afterDrop.ok) return;

    const reinstateSource: Source = {
      id: "src_reinstate_booking",
      kind: "reply",
      text: "Actually please bring back the table booking form.",
      createdAt: REPLY_3_AT,
    };
    const reinstateProp = buildProposalFromReply({
      project: afterDrop.value,
      source: reinstateSource,
      replyDraft: {
        summary: "Reinstate table booking",
        newItems: [
          {
            tempId: "booking_v2",
            title: "Table booking form",
            description: "Reinstated by client",
            commitment: "confirmed",
            specStatus: "under-specified",
            evidenceQuotes: ["bring back the table booking form"],
            linkedDecisionTempIds: [],
          },
        ],
        itemUpdates: [],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_reinstate_1",
    });
    expect(reinstateProp.ok).toBe(true);
    if (!reinstateProp.ok) return;

    const afterReinstate = applyProposal({
      project: afterDrop.value,
      proposal: reinstateProp.value,
      now: REPLY_3_AT,
      revisionId: "rev_reinstate_1",
    });
    expect(afterReinstate.ok).toBe(true);
    if (!afterReinstate.ok) return;

    expect(afterReinstate.value.version).toBe(3);
    expect(afterReinstate.value.sources).toHaveLength(3);
    expect(afterReinstate.value.items.find((i) => i.id === "item_booking")?.lifecycle).toBe("superseded");
    expect(afterReinstate.value.items.some((i) => i.id !== "item_booking" && i.title === "Table booking form" && i.lifecycle === "active")).toBe(true);
  });
});

describe("Adversarial: DecisionGraph chained & round-trip", () => {
  it("evaluates chained dependencies (A -> B -> C) and reverses cleanly when A changes", () => {
    const decisions: Decision[] = [
      {
        id: "dec_a",
        title: "Ordering",
        question: "Ordering method?",
        linkedItemIds: [],
        evidence: [],
        origin: "missing",
        impact: "quote-blocking",
        status: "open",
        options: [
          { id: "opt_wa", label: "WhatsApp" },
          { id: "opt_web", label: "Website" },
        ],
        answer: null,
      },
      {
        id: "dec_b",
        title: "Gateway",
        question: "Which gateway?",
        linkedItemIds: [],
        evidence: [],
        origin: "missing",
        impact: "quote-blocking",
        status: "open",
        options: [{ id: "opt_stripe", label: "Stripe" }],
        answer: null,
      },
      {
        id: "dec_c",
        title: "Refund policy",
        question: "Online refund policy?",
        linkedItemIds: [],
        evidence: [],
        origin: "missing",
        impact: "detail",
        status: "open",
        options: [{ id: "opt_auto", label: "Auto" }],
        answer: null,
      },
    ];

    const state: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      items: [],
      reviewFlags: [],
      decisions,
      dependencies: [
        {
          id: "dep_ab",
          triggerDecisionId: "dec_a",
          condition: { operator: "equals", optionId: "opt_web" },
          effects: [{ targetType: "decision", targetId: "dec_b", action: "activate" }],
        },
        {
          id: "dep_bc",
          triggerDecisionId: "dec_b",
          condition: { operator: "equals", optionId: "opt_stripe" },
          effects: [{ targetType: "decision", targetId: "dec_c", action: "activate" }],
        },
      ],
    };

    expect(isConditionSatisfied(state.dependencies[0]!, state.decisions)).toBe(false);

    // Resolve A=web -> B becomes open, C remains deactivated (B unanswered)
    const s1 = resolveDecision({
      project: state,
      decisionId: "dec_a",
      answer: { optionId: "opt_web", text: "Website", evidence: [] },
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_s1",
    });
    expect(s1.ok).toBe(true);
    if (!s1.ok) return;
    expect(s1.value.decisions.find((d) => d.id === "dec_b")?.status).toBe("open");
    expect(s1.value.decisions.find((d) => d.id === "dec_c")?.status).toBe("deactivated");

    // Resolve B=stripe -> C becomes open
    const s2 = resolveDecision({
      project: s1.value,
      decisionId: "dec_b",
      answer: { optionId: "opt_stripe", text: "Stripe", evidence: [] },
      now: REPLY_2_AT,
      revisionId: "rev_s2",
    });
    expect(s2.ok).toBe(true);
    if (!s2.ok) return;
    expect(s2.value.decisions.find((d) => d.id === "dec_c")?.status).toBe("open");

    // Flip A=wa -> B deactivates AND C deactivates transitively!
    const s3 = resolveDecision({
      project: s2.value,
      decisionId: "dec_a",
      answer: { optionId: "opt_wa", text: "WhatsApp", evidence: [] },
      now: REPLY_3_AT,
      revisionId: "rev_s3",
    });
    expect(s3.ok).toBe(true);
    if (!s3.ok) return;
    expect(s3.value.decisions.find((d) => d.id === "dec_b")?.status).toBe("deactivated");
    expect(s3.value.decisions.find((d) => d.id === "dec_c")?.status).toBe("deactivated");

    // Idempotent check
    const s3Again = propagateDependencies(s3.value);
    expect(s3Again.ok).toBe(true);
    if (!s3Again.ok) return;
    expect(s3Again.value).toEqual(s3.value);
  });

  it("handles 3-node dependency cycles safely", () => {
    const decisions: Decision[] = ["a", "b", "c"].map((k) => ({
      id: `dec_${k}`,
      title: k,
      question: `${k}?`,
      linkedItemIds: [],
      evidence: [],
      origin: "missing",
      impact: "detail",
      status: "open",
      options: [{ id: `opt_${k}`, label: k }],
      answer: null,
    }));
    const cyclic: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      items: [],
      reviewFlags: [],
      decisions,
      dependencies: [
        {
          id: "d1",
          triggerDecisionId: "dec_a",
          condition: { operator: "equals", optionId: "opt_a" },
          effects: [{ targetType: "decision", targetId: "dec_b", action: "activate" }],
        },
        {
          id: "d2",
          triggerDecisionId: "dec_b",
          condition: { operator: "equals", optionId: "opt_b" },
          effects: [{ targetType: "decision", targetId: "dec_c", action: "activate" }],
        },
        {
          id: "d3",
          triggerDecisionId: "dec_c",
          condition: { operator: "equals", optionId: "opt_c" },
          effects: [{ targetType: "decision", targetId: "dec_a", action: "activate" }],
        },
      ],
    };

    const result = propagateDependencies(cyclic);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("DEPENDENCY_CYCLE");
  });
});

describe("Adversarial: ScopeGuard & artifact consistency", () => {
  it("falls back to general domain on mixed-domain briefs", () => {
    expect(
      inferProjectDomain("We need a restaurant website and also weekly YouTube video editing.")
    ).toBe("general");
  });

  it("never leaks pending, tentative, excluded, or builder-edited items into checklist across multiple transitions", () => {
    const reviewed = updateItemManually({
      project: RESTAURANT_PROJECT_STATE,
      itemId: "item_menu",
      patch: { reviewStatus: "reviewed" },
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_m1",
    });
    expect(reviewed.ok).toBe(true);
    if (!reviewed.ok) return;

    const builderEdit = updateItemManually({
      project: reviewed.value,
      itemId: "item_booking",
      patch: {
        description: "Builder rewrote booking form scope",
        reviewStatus: "reviewed",
      },
      now: REPLY_2_AT,
      revisionId: "rev_m2",
    });
    expect(builderEdit.ok).toBe(true);
    if (!builderEdit.ok) return;

    const artifacts = compileArtifacts(builderEdit.value);
    expect(artifacts.ok).toBe(true);
    if (!artifacts.ok) return;

    expect(artifacts.value.checklist.map((c) => c.itemId)).toEqual(["item_menu"]);
    expect(artifacts.value.exclusions.map((e) => e.itemId)).toEqual([
      "item_loyalty_exclusion",
    ]);
    expect(detectGaps(builderEdit.value).length).toBeGreaterThan(0);
  });
});

describe("Adversarial: E5.1.1 proposal evidence & dependency pre-validation", () => {
  it("rejects fabricated evidence in update_decision proposals", () => {
    const proposal: ChangeProposal = {
      id: "prop_bad_upd_dec",
      projectId: RESTAURANT_PROJECT_STATE.id,
      baseVersion: RESTAURANT_PROJECT_STATE.version,
      source: RESTAURANT_REPLY_SOURCE,
      changes: [
        {
          type: "update_decision",
          decisionId: "dec_ordering_method",
          previous: { title: RESTAURANT_PROJECT_STATE.decisions[0]!.title },
          next: {
            title: "Updated decision title",
            evidence: [
              {
                sourceId: RESTAURANT_REPLY_SOURCE.id,
                quote: "completely invented quote",
                start: 0,
                end: 25,
              },
            ],
          },
        },
      ],
      reviewFlags: [],
    };
    const result = validateProposal({ project: RESTAURANT_PROJECT_STATE, proposal });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("EVIDENCE_NOT_FOUND");
  });

  it("rejects invalid dependency trigger, option, and target references in validateProposal", () => {
    const makeDepProposal = (dep: ProjectState["dependencies"][number]): ChangeProposal => ({
      id: "prop_bad_dep",
      projectId: RESTAURANT_PROJECT_STATE.id,
      baseVersion: RESTAURANT_PROJECT_STATE.version,
      source: RESTAURANT_REPLY_SOURCE,
      changes: [{ type: "add_dependency", dependency: dep }],
      reviewFlags: [],
    });

    const badTrigger = validateProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: makeDepProposal({
        id: "dep_bad_trigger",
        triggerDecisionId: "dec_missing",
        condition: { operator: "equals", optionId: "opt_online_pay" },
        effects: [{ targetType: "item", targetId: "item_menu", action: "activate" }],
      }),
    });
    expect(badTrigger.ok).toBe(false);

    const badOption = validateProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: makeDepProposal({
        id: "dep_bad_opt",
        triggerDecisionId: "dec_ordering_method",
        condition: { operator: "equals", optionId: "opt_missing" },
        effects: [{ targetType: "item", targetId: "item_menu", action: "activate" }],
      }),
    });
    expect(badOption.ok).toBe(false);

    const badTarget = validateProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: makeDepProposal({
        id: "dep_bad_target",
        triggerDecisionId: "dec_ordering_method",
        condition: { operator: "equals", optionId: "opt_online_pay" },
        effects: [{ targetType: "item", targetId: "item_missing", action: "activate" }],
      }),
    });
    expect(badTarget.ok).toBe(false);
  });

  it("rejects a proposal introducing a dependency cycle in validateProposal", () => {
    const proposal: ChangeProposal = {
      id: "prop_cycle",
      projectId: RESTAURANT_PROJECT_STATE.id,
      baseVersion: RESTAURANT_PROJECT_STATE.version,
      source: RESTAURANT_REPLY_SOURCE,
      changes: [
        {
          type: "add_dependency",
          dependency: {
            id: "dep_self_cycle",
            triggerDecisionId: "dec_ordering_method",
            condition: { operator: "equals", optionId: "opt_whatsapp" },
            effects: [
              {
                targetType: "decision",
                targetId: "dec_ordering_method",
                action: "deactivate",
              },
            ],
          },
        },
      ],
      reviewFlags: [],
    };
    const result = validateProposal({ project: RESTAURANT_PROJECT_STATE, proposal });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("DEPENDENCY_CYCLE");
  });

  it("accepts valid dependencies referencing records added within the same proposal", () => {
    const proposal: ChangeProposal = {
      id: "prop_coherent_dep",
      projectId: RESTAURANT_PROJECT_STATE.id,
      baseVersion: RESTAURANT_PROJECT_STATE.version,
      source: RESTAURANT_REPLY_SOURCE,
      changes: [
        {
          type: "add_item",
          item: {
            id: "item_instagram_gallery",
            title: "Instagram gallery section",
            description: "Gallery section",
            provenance: "client-quoted",
            commitment: "confirmed",
            specStatus: "under-specified",
            lifecycle: "active",
            reviewStatus: "pending",
            evidence: [
              {
                sourceId: RESTAURANT_REPLY_SOURCE.id,
                quote: "add an Instagram gallery section",
                start: 72,
                end: 104,
              },
            ],
            linkedDecisionIds: [],
          },
        },
        {
          type: "add_decision",
          decision: {
            id: "dec_gallery_layout",
            title: "Gallery layout",
            question: "Grid or carousel?",
            linkedItemIds: ["item_instagram_gallery"],
            evidence: [],
            origin: "missing",
            impact: "detail",
            status: "open",
            options: [{ id: "opt_grid", label: "Grid" }],
            answer: null,
          },
        },
        {
          type: "add_dependency",
          dependency: {
            id: "dep_gallery_layout",
            triggerDecisionId: "dec_gallery_layout",
            condition: { operator: "equals", optionId: "opt_grid" },
            effects: [
              {
                targetType: "item",
                targetId: "item_instagram_gallery",
                action: "activate",
              },
            ],
          },
        },
      ],
      reviewFlags: [],
    };
    const result = validateProposal({ project: RESTAURANT_PROJECT_STATE, proposal });
    expect(result.ok).toBe(true);
  });
});
