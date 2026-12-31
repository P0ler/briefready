import { describe, expect, it } from "vitest";
import type { ChangeProposal, ReplyDraft, Source } from "@/lib/contracts";
import {
  applyProposal,
  buildProposalFromReply,
  compileArtifacts,
  validateProposal,
} from "@/lib/engine";
import {
  RESTAURANT_CHANGE_PROPOSAL,
  RESTAURANT_PROJECT_STATE,
  RESTAURANT_REPLY_SOURCE,
  SYNTHETIC_REPLY_AT,
} from "../fixtures";

describe("ClarifyLoop proposal construction, validation, and atomic application", () => {
  it("builds a valid proposal from a ReplyDraft and applies it atomically without mutating input", () => {
    const snapshot = structuredClone(RESTAURANT_PROJECT_STATE);
    const replyDraft: ReplyDraft = {
      summary: "Client chose WhatsApp ordering and added Instagram gallery.",
      newItems: [
        {
          tempId: "ig_gallery",
          title: "Instagram gallery section",
          description: "Photo gallery from Instagram.",
          commitment: "confirmed",
          specStatus: "under-specified",
          evidenceQuotes: ["add an Instagram gallery section"],
          linkedDecisionTempIds: [],
        },
      ],
      itemUpdates: [],
      decisionResolutions: [
        {
          targetDecisionId: "dec_ordering_method",
          selectedOptionId: "opt_whatsapp",
          customAnswerText: "WhatsApp ordering selected; no online payment.",
          evidenceQuotes: [
            "Let's go with WhatsApp ordering for now, no online payment",
          ],
        },
      ],
      newDecisions: [],
      newRecommendations: [
        {
          title: "Add lazy loading for gallery photos",
          description: "Improves page load speed on mobile networks.",
          category: "best-practice",
        },
      ],
    };

    const built = buildProposalFromReply({
      project: RESTAURANT_PROJECT_STATE,
      source: RESTAURANT_REPLY_SOURCE,
      replyDraft,
      proposalId: "prop_build_1",
    });

    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.value.projectId).toBe(RESTAURANT_PROJECT_STATE.id);
    expect(built.value.baseVersion).toBe(RESTAURANT_PROJECT_STATE.version);
    expect(RESTAURANT_PROJECT_STATE).toEqual(snapshot);

    const applied = applyProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: built.value,
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_apply_1",
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    expect(applied.value.version).toBe(RESTAURANT_PROJECT_STATE.version + 1);
    expect(applied.value.sources).toHaveLength(2);
    expect(
      applied.value.decisions.find((d) => d.id === "dec_ordering_method")?.status
    ).toBe("resolved");
    expect(
      applied.value.items.some((i) => i.title === "Instagram gallery section")
    ).toBe(true);
    // Recommendation stays isolated from items
    expect(
      applied.value.items.some((i) => i.title.includes("lazy loading"))
    ).toBe(false);
    expect(
      applied.value.recommendations.some((r) =>
        r.title.includes("lazy loading")
      )
    ).toBe(true);
    // Original state unchanged
    expect(RESTAURANT_PROJECT_STATE).toEqual(snapshot);
  });

  it("supports withdrawal (supersede) and keeps historical sources intact", () => {
    const replyText = "Please drop the table booking form for now.";
    const replySource: Source = {
      id: "src_reply_drop",
      kind: "reply",
      text: replyText,
      createdAt: SYNTHETIC_REPLY_AT,
    };
    const replyDraft: ReplyDraft = {
      summary: "Drop table booking form.",
      newItems: [],
      itemUpdates: [
        {
          targetItemId: "item_booking",
          supersede: true,
          evidenceQuotes: ["drop the table booking form"],
        },
      ],
      decisionResolutions: [],
      newDecisions: [],
      newRecommendations: [],
    };

    const built = buildProposalFromReply({
      project: RESTAURANT_PROJECT_STATE,
      source: replySource,
      replyDraft,
      proposalId: "prop_drop",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const applied = applyProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: built.value,
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_drop",
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const booking = applied.value.items.find((i) => i.id === "item_booking");
    expect(booking?.lifecycle).toBe("superseded");
    expect(booking?.evidence.length).toBeGreaterThan(0);

    const artifacts = compileArtifacts(applied.value);
    expect(artifacts.ok).toBe(true);
    if (!artifacts.ok) return;
    expect(
      artifacts.value.checklist.some((c) => c.itemId === "item_booking")
    ).toBe(false);
  });

  it("keeps uncertain replies unresolved with review flags", () => {
    const replySource: Source = {
      id: "src_reply_unsure",
      kind: "reply",
      text: "Maybe we will do WhatsApp ordering, not sure yet.",
      createdAt: SYNTHETIC_REPLY_AT,
    };
    const built = buildProposalFromReply({
      project: RESTAURANT_PROJECT_STATE,
      source: replySource,
      replyDraft: {
        summary: "Uncertain ordering preference",
        newItems: [],
        itemUpdates: [],
        decisionResolutions: [
          {
            targetDecisionId: "dec_ordering_method",
            selectedOptionId: "opt_whatsapp",
            customAnswerText: null,
            evidenceQuotes: ["Maybe we will do WhatsApp ordering, not sure yet"],
          },
        ],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_unsure",
    });

    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.value.changes).toHaveLength(0);
    expect(built.value.reviewFlags.length).toBeGreaterThan(0);
  });

  it("rejects stale proposals, wrong project IDs, duplicate source IDs, and mismatched previous values", () => {
    const stale: ChangeProposal = {
      ...RESTAURANT_CHANGE_PROPOSAL,
      baseVersion: 0,
    };
    const staleResult = validateProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: stale,
    });
    expect(staleResult.ok).toBe(false);
    if (!staleResult.ok) expect(staleResult.error.code).toBe("STALE_VERSION");

    const wrongProject: ChangeProposal = {
      ...RESTAURANT_CHANGE_PROPOSAL,
      projectId: "proj_other",
    };
    const wrongResult = validateProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: wrongProject,
    });
    expect(wrongResult.ok).toBe(false);
    if (!wrongResult.ok) expect(wrongResult.error.code).toBe("PROJECT_MISMATCH");

    const dupSource: ChangeProposal = {
      ...RESTAURANT_CHANGE_PROPOSAL,
      source: RESTAURANT_PROJECT_STATE.sources[0]!,
    };
    const dupResult = validateProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: dupSource,
    });
    expect(dupResult.ok).toBe(false);
    if (!dupResult.ok) expect(dupResult.error.code).toBe("DUPLICATE_ID");

    const badPrevious: ChangeProposal = {
      ...RESTAURANT_CHANGE_PROPOSAL,
      changes: [
        {
          type: "resolve_decision",
          decisionId: "dec_ordering_method",
          previousStatus: "resolved",
          previousAnswer: null,
          nextStatus: "resolved",
          nextAnswer: {
            optionId: "opt_whatsapp",
            text: "WhatsApp ordering",
            evidence: [
              {
                sourceId: RESTAURANT_REPLY_SOURCE.id,
                quote: "Let's go with WhatsApp ordering for now, no online payment",
                start: 0,
                end: 58,
              },
            ],
          },
        },
      ],
    };
    const badPrevResult = validateProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: badPrevious,
    });
    expect(badPrevResult.ok).toBe(false);
    if (!badPrevResult.ok) {
      expect(badPrevResult.error.code).toBe("INVALID_TRANSITION");
    }
  });
});
