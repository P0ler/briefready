import { describe, expect, it } from "vitest";
import type {
  ChangeProposal,
  Decision,
  Evidence,
  ProjectState,
  Source,
} from "@/lib/contracts";
import {
  applyAuthorizedBatch,
  applyProposal,
  authorizeProposalPendingChanges,
  buildBuilderAuthorizationBinding,
  buildProposalFromReply,
  clearConditionalScope,
  compileArtifacts,
  fingerprintOperation,
  resolveDecision,
  updateItemManually,
  validateProjectState,
  validateProposal,
} from "@/lib/engine";
import {
  checkPendingChangeAuthorization,
  isAdequateItemEvidence,
} from "@/lib/engine/shared";
import {
  importProjectFromJson,
  loadProject,
  migrateLegacySourceSequences,
  saveProject,
  type StorageAdapter,
} from "@/lib/storage";

const T1 = "2027-01-01T09:00:00.000Z";
const T2 = "2027-01-01T09:10:00.000Z";
const T3 = "2027-01-01T09:20:00.000Z";
const NOW = "2027-01-01T10:00:00.000Z";

function span(source: Source, quote: string): Evidence {
  const start = source.text.indexOf(quote);
  if (start === -1) {
    throw new Error(`Quote not found: "${quote}" in "${source.text}"`);
  }
  return {
    sourceId: source.id,
    quote,
    start,
    end: start + quote.length,
  };
}

function makeMemoryStorage(): StorageAdapter {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key(index: number) {
      return [...data.keys()][index] ?? null;
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
}

function baseProject(overrides: Partial<ProjectState> = {}): ProjectState {
  const s1: Source = {
    id: "s1",
    kind: "initial",
    text: "We need a restaurant website with table booking. Budget is INR 20,000.",
    createdAt: T1,
    sequence: 1,
  };
  return {
    schemaVersion: 1,
    id: "proj_e12",
    title: "E12 Hardening Project",
    version: 1,
    createdAt: T1,
    updatedAt: T1,
    sources: [s1],
    items: [
      {
        id: "i_budget",
        title: "Budget is INR 20,000",
        description: "Confirmed budget.",
        provenance: "client-quoted",
        commitment: "confirmed",
        specStatus: "actionable",
        lifecycle: "active",
        reviewStatus: "reviewed",
        evidence: [span(s1, "Budget is INR 20,000")],
        linkedDecisionIds: [],
      },
    ],
    decisions: [],
    dependencies: [],
    recommendations: [],
    reviewFlags: [],
    revisions: [
      {
        id: "rev_1",
        sourceId: "s1",
        createdAt: T1,
        summary: "Initial analysis",
        changes: [],
      },
    ],
    ...overrides,
  };
}

describe("E12.1 & E12.1C — Explicit Authorization and Evidence Lifecycle Hardening", () => {
  describe("P3A & P3B: Deferred-change authorization binding", () => {
    const s1: Source = {
      id: "s1",
      kind: "initial",
      text: "Budget is INR 20,000. We need a website.",
      createdAt: T1,
      sequence: 1,
    };
    const s2: Source = {
      id: "s2",
      kind: "reply",
      text: "Maybe increase budget to INR 25,000. Sounds good on the color scheme!",
      createdAt: T2,
      sequence: 2,
    };
    const s3Distinct: Source = {
      id: "s3d",
      kind: "reply",
      text: "Yes, add the WhatsApp bot. Also confirmed—include the photo gallery.",
      createdAt: T3,
    };
    const s3Shared: Source = {
      id: "s3s",
      kind: "reply",
      text: "Yes, approve both changes.",
      createdAt: T3,
    };
    const s3Conflict: Source = {
      id: "s3c",
      kind: "reply",
      text: "Yes, go ahead. Hold off on multi-currency for now.",
      createdAt: T3,
    };

    const makePendingDecision = (
      id: string,
      targetItemId: string,
      proposalSource: Source,
      proposalQuote: string
    ): Decision => ({
      id,
      title: `Confirm ${targetItemId}`,
      question: `Confirm change to ${targetItemId}?`,
      linkedItemIds: [targetItemId],
      evidence: [span(proposalSource, proposalQuote)],
      origin: "ambiguity",
      impact: "quote-blocking",
      status: "open",
      options: [
        { id: "opt_yes", label: "Yes, apply change" },
        { id: "opt_no", label: "No, keep original" },
      ],
      answer: null,
      pendingChange: {
        id: `pc_${id}`,
        targetItemId,
        acceptOptionId: "opt_yes",
        operation: {
          kind: "revise",
          previous: { title: "Budget is INR 20,000" },
          next: { title: "Budget is INR 25,000" },
        },
        proposalEvidence: [span(proposalSource, proposalQuote)],
        status: "pending",
      },
    });

    it("blocks same-source self-authorization and reordered older-sequence evidence (P3A)", () => {
      const dBudget = makePendingDecision(
        "d_budget",
        "i_budget",
        s2,
        "Maybe increase budget to INR 25,000"
      );

      const sameSrc = checkPendingChangeAuthorization({
        pendingChange: dBudget.pendingChange!,
        decisionId: dBudget.id,
        answerText: "Yes, apply change",
        evidence: [span(s2, "Sounds good on the color scheme!")],
        sourceMap: new Map([
          [s1.id, s1],
          [s2.id, s2],
        ]),
        projectSources: [s1, s2],
      });
      expect(sameSrc.authorized).toBe(false);

      const reordered = checkPendingChangeAuthorization({
        pendingChange: dBudget.pendingChange!,
        decisionId: dBudget.id,
        answerText: "Yes, apply change",
        evidence: [span(s1, "Budget is INR 20,000.")],
        sourceMap: new Map([
          [s1.id, s1],
          [s2.id, s2],
        ]),
        projectSources: [s2, s1],
      });
      expect(reordered.authorized).toBe(false);

      const proj = baseProject({
        sources: [s2, s1],
        decisions: [dBudget],
      });
      const directAttempt = resolveDecision({
        project: proj,
        decisionId: "d_budget",
        answer: {
          optionId: "opt_yes",
          text: "Yes, apply change",
          evidence: [span(s2, "Sounds good on the color scheme!")],
        },
        now: NOW,
        revisionId: "rev_bypass",
      });
      expect(directAttempt.ok).toBe(false);
    });

    it("holds shared-span multi-decision approval, allows distinct spans, and catches same-reply conflicts (P3B)", () => {
      const proj = baseProject({
        sources: [s1, s2],
        items: [
          {
            id: "i_bot",
            title: "WhatsApp bot",
            description: "Bot",
            provenance: "client-quoted",
            commitment: "tentative",
            specStatus: "under-specified",
            lifecycle: "active",
            reviewStatus: "reviewed",
            evidence: [span(s1, "We need a website")],
            linkedDecisionIds: ["d_bot"],
          },
          {
            id: "i_gallery",
            title: "Photo gallery",
            description: "Gallery",
            provenance: "client-quoted",
            commitment: "tentative",
            specStatus: "under-specified",
            lifecycle: "active",
            reviewStatus: "reviewed",
            evidence: [span(s1, "We need a website")],
            linkedDecisionIds: ["d_gallery"],
          },
        ],
        decisions: [
          {
            ...makePendingDecision(
              "d_bot",
              "i_bot",
              s2,
              "Maybe increase budget to INR 25,000"
            ),
            pendingChange: {
              id: "pc_bot",
              targetItemId: "i_bot",
              acceptOptionId: "opt_yes",
              operation: {
                kind: "revise",
                previous: { commitment: "tentative" },
                next: { commitment: "confirmed" },
              },
              proposalEvidence: [span(s2, "Maybe increase budget to INR 25,000")],
              status: "pending",
            },
          },
          {
            ...makePendingDecision(
              "d_gallery",
              "i_gallery",
              s2,
              "Maybe increase budget to INR 25,000"
            ),
            pendingChange: {
              id: "pc_gallery",
              targetItemId: "i_gallery",
              acceptOptionId: "opt_yes",
              operation: {
                kind: "revise",
                previous: { commitment: "tentative" },
                next: { commitment: "confirmed" },
              },
              proposalEvidence: [span(s2, "Maybe increase budget to INR 25,000")],
              status: "pending",
            },
          },
        ],
      });

      // Shared span in buildProposalFromReply is held open with enforceable authorization-hold flags.
      const sharedProp = buildProposalFromReply({
        project: proj,
        source: s3Shared,
        proposalId: "prop_shared",
        replyDraft: {
          summary: "Batch approval",
          newItems: [],
          itemUpdates: [],
          newDecisions: [],
          newRecommendations: [],
          decisionResolutions: [
            {
              targetDecisionId: "d_bot",
              selectedOptionId: "opt_yes",
              customAnswerText: "Yes, approve both changes.",
              evidenceQuotes: ["Yes, approve both changes."],
            },
            {
              targetDecisionId: "d_gallery",
              selectedOptionId: "opt_yes",
              customAnswerText: "Yes, approve both changes.",
              evidenceQuotes: ["Yes, approve both changes."],
            },
          ],
        },
      });
      expect(sharedProp.ok).toBe(true);
      if (sharedProp.ok) {
        expect(sharedProp.value.changes).toHaveLength(0);
        expect(sharedProp.value.reviewFlags.every((f) => f.kind === "authorization-hold")).toBe(
          true
        );
      }

      // Crafted direct proposal reusing the same span for 2 pendingChanges is rejected.
      const sharedEv = span(s3Shared, "Yes, approve both changes.");
      const crafted: ChangeProposal = {
        id: "prop_crafted",
        projectId: proj.id,
        baseVersion: proj.version,
        source: { ...s3Shared, sequence: 3 },
        changes: [
          {
            type: "resolve_decision",
            decisionId: "d_bot",
            previousStatus: "open",
            previousAnswer: null,
            nextStatus: "resolved",
            nextAnswer: { optionId: "opt_yes", text: "Yes", evidence: [sharedEv] },
          },
          {
            type: "resolve_decision",
            decisionId: "d_gallery",
            previousStatus: "open",
            previousAnswer: null,
            nextStatus: "resolved",
            nextAnswer: { optionId: "opt_yes", text: "Yes", evidence: [sharedEv] },
          },
        ],
        reviewFlags: [],
      };
      expect(validateProposal({ project: proj, proposal: crafted }).ok).toBe(false);
      expect(
        applyProposal({ project: proj, proposal: crafted, now: NOW, revisionId: "rev_c" }).ok
      ).toBe(false);

      // Distinct spans in one reply produce ai-proposal candidates; unverified
      // applyProposal fails closed until upgraded via authorizeProposalPendingChanges.
      const distinctProp = buildProposalFromReply({
        project: proj,
        source: s3Distinct,
        proposalId: "prop_distinct",
        replyDraft: {
          summary: "Two distinct confirmations",
          newItems: [],
          itemUpdates: [],
          newDecisions: [],
          newRecommendations: [],
          decisionResolutions: [
            {
              targetDecisionId: "d_bot",
              selectedOptionId: "opt_yes",
              customAnswerText: "Yes, add the WhatsApp bot.",
              evidenceQuotes: ["Yes, add the WhatsApp bot."],
            },
            {
              targetDecisionId: "d_gallery",
              selectedOptionId: "opt_yes",
              customAnswerText: "Also confirmed—include the photo gallery.",
              evidenceQuotes: ["Also confirmed—include the photo gallery."],
            },
          ],
        },
      });
      expect(distinctProp.ok).toBe(true);
      if (distinctProp.ok) {
        // Direct apply without explicit builder verification fails closed.
        expect(
          applyProposal({
            project: proj,
            proposal: distinctProp.value,
            now: NOW,
            revisionId: "rev_unauth_fail",
          }).ok
        ).toBe(false);

        const authorized = authorizeProposalPendingChanges({
          project: proj,
          proposal: distinctProp.value,
          decisionIds: ["d_bot", "d_gallery"],
          verifiedAt: NOW,
        });
        expect(authorized.ok).toBe(true);
        if (authorized.ok) {
          const applied = applyProposal({
            project: proj,
            proposal: authorized.value,
            now: NOW,
            revisionId: "rev_distinct",
          });
          expect(applied.ok).toBe(true);
          if (applied.ok) {
            expect(
              applied.value.decisions.filter((d) => d.pendingChange?.status === "applied")
            ).toHaveLength(2);
          }
        }
      }

      // Same-reply target conflict check blocks auto-acceptance.
      const dMulti = makePendingDecision(
        "d_multi",
        "i_multi",
        s2,
        "Maybe increase budget to INR 25,000"
      );
      const conflictAuth = checkPendingChangeAuthorization({
        pendingChange: dMulti.pendingChange!,
        decisionId: dMulti.id,
        answerText: "Yes, go ahead.",
        evidence: [span(s3Conflict, "Yes, go ahead.")],
        sourceMap: new Map([
          [s1.id, s1],
          [s2.id, s2],
          [s3Conflict.id, s3Conflict],
        ]),
        projectSources: [s1, s2, s3Conflict],
        targetItemTitle: "Multi-currency checkout",
      });
      expect(conflictAuth.authorized).toBe(false);
    });
  });

  describe("E12.1C: AuthorizationBinding, canonical Source.sequence & batch recovery", () => {
    it("blocks unverified sequential shared-span reuse, allows explicit builder-verified bindings, rejects stale fingerprints and manual-override", () => {
      const s1: Source = { id: "s1", kind: "initial", text: "We need a website.", createdAt: T1, sequence: 1 };
      const s2: Source = { id: "s2", kind: "reply", text: "Maybe add bot and gallery.", createdAt: T1, sequence: 2 };
      const s3: Source = { id: "s3", kind: "reply", text: "Yes, approve both changes.", createdAt: T1, sequence: 3 };
      const sharedEv = span(s3, "Yes, approve both changes.");

      const makeDec = (id: string, target: string): Decision => ({
        id,
        title: `Confirm ${target}`,
        question: `Confirm ${target}?`,
        linkedItemIds: [target],
        evidence: [span(s2, "Maybe add bot and gallery.")],
        origin: "ambiguity",
        impact: "quote-blocking",
        status: "open",
        options: [
          { id: "opt_yes", label: "Yes" },
          { id: "opt_no", label: "No" },
        ],
        answer: null,
        pendingChange: {
          id: `pc_${id}`,
          targetItemId: target,
          acceptOptionId: "opt_yes",
          operation: {
            kind: "revise",
            previous: { commitment: "tentative" },
            next: { commitment: "confirmed" },
          },
          proposalEvidence: [span(s2, "Maybe add bot and gallery.")],
          status: "pending",
        },
      });

      // Equal timestamps T1 across ALL sources remain strictly ordered via sequence.
      const proj = baseProject({
        sources: [s3, s1, s2], // deliberately scrambled array order!
        items: [
          { id: "i_bot", title: "WhatsApp bot", description: "", provenance: "client-quoted", commitment: "tentative", specStatus: "under-specified", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "We need a website.")], linkedDecisionIds: ["d_bot"] },
          { id: "i_gal", title: "Photo gallery", description: "", provenance: "client-quoted", commitment: "tentative", specStatus: "under-specified", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "We need a website.")], linkedDecisionIds: ["d_gal"] },
        ],
        decisions: [makeDec("d_bot", "i_bot"), makeDec("d_gal", "i_gal")],
      });

      // Forged manual-override binding is rejected.
      const manualAttempt = resolveDecision({
        project: proj,
        decisionId: "d_bot",
        answer: {
          optionId: "opt_yes",
          text: "Yes",
          evidence: [sharedEv],
          authorizationBinding: {
            decisionId: "d_bot",
            pendingChangeId: "pc_d_bot",
            operationFingerprint: fingerprintOperation(proj.decisions[0]!.pendingChange!.operation),
            baseVersion: proj.version,
            mode: "manual-override",
            evidence: [sharedEv],
            verifiedAt: NOW,
          },
        },
        now: NOW,
        revisionId: "rev_mo",
      });
      expect(manualAttempt.ok).toBe(false);

      // Stale operation fingerprint is rejected.
      const staleFp = resolveDecision({
        project: proj,
        decisionId: "d_bot",
        answer: {
          optionId: "opt_yes",
          text: "Yes",
          evidence: [sharedEv],
          authorizationBinding: {
            decisionId: "d_bot",
            pendingChangeId: "pc_d_bot",
            operationFingerprint: "op:stale",
            baseVersion: proj.version,
            mode: "builder-verified",
            evidence: [sharedEv],
            verifiedAt: NOW,
          },
        },
        now: NOW,
        revisionId: "rev_stale_fp",
      });
      expect(staleFp.ok).toBe(false);

      // Sequential unverified resolveDecision calls are blocked (require builder-verified binding).
      const r1Unauth = resolveDecision({
        project: proj,
        decisionId: "d_bot",
        answer: { optionId: "opt_yes", text: "Yes, approve both changes.", evidence: [sharedEv] },
        now: NOW,
        revisionId: "rev_s1_unauth",
      });
      expect(r1Unauth.ok).toBe(false);

      const b1 = buildBuilderAuthorizationBinding({
        project: proj,
        decisionId: "d_bot",
        evidence: [sharedEv],
        verifiedAt: NOW,
        revisionId: "rev_s1",
      });
      expect(b1.ok).toBe(true);
      if (!b1.ok) return;
      const r1 = resolveDecision({
        project: proj,
        decisionId: "d_bot",
        answer: {
          optionId: "opt_yes",
          text: "Yes, approve both changes.",
          evidence: [sharedEv],
          authorizationBinding: b1.value,
        },
        now: NOW,
        revisionId: "rev_s1",
      });
      expect(r1.ok).toBe(true);
      if (r1.ok) {
        const unverifiedReuse = resolveDecision({
          project: r1.value,
          decisionId: "d_gal",
          answer: { optionId: "opt_yes", text: "Yes, approve both changes.", evidence: [sharedEv] },
          now: NOW,
          revisionId: "rev_s2_fail",
        });
        expect(unverifiedReuse.ok).toBe(false);

        // Governed explicit builder-verified binding allows intentional batch completion.
        const binding = buildBuilderAuthorizationBinding({
          project: r1.value,
          decisionId: "d_gal",
          evidence: [sharedEv],
          verifiedAt: NOW,
          revisionId: "rev_s2_ok",
        });
        expect(binding.ok).toBe(true);
        if (binding.ok) {
          const r2 = resolveDecision({
            project: r1.value,
            decisionId: "d_gal",
            answer: {
              optionId: "opt_yes",
              text: "Yes, approve both changes.",
              evidence: [sharedEv],
              authorizationBinding: binding.value,
            },
            now: NOW,
            revisionId: "rev_s2_ok",
          });
          expect(r2.ok).toBe(true);
          if (r2.ok) {
            expect(
              r2.value.decisions.filter((d) => d.pendingChange?.status === "applied")
            ).toHaveLength(2);
          }
        }
      }
    });

    it("rejects duplicate source sequence and caller-manipulated reply sequence", () => {
      const s1: Source = { id: "s1", kind: "initial", text: "Hello.", createdAt: T1, sequence: 1 };
      const s2Dup: Source = { id: "s2", kind: "reply", text: "World.", createdAt: T2, sequence: 1 };
      expect(validateProjectState(baseProject({ sources: [s1, s2Dup] })).ok).toBe(false);

      const prop = buildProposalFromReply({
        project: baseProject({ sources: [s1] }),
        source: { id: "s2", kind: "reply", text: "Update.", createdAt: T2, sequence: 99 },
        proposalId: "p_bad_seq",
        replyDraft: {
          summary: "Bad seq",
          newItems: [],
          itemUpdates: [],
          decisionResolutions: [],
          newDecisions: [],
          newRecommendations: [],
        },
      });
      expect(prop.ok).toBe(false);
    });
  });

  describe("P4: Whole-token, numeric continuity, polarity-prefix and Unicode boundaries", () => {
    it("rejects partial tokens, partial formatted numbers, polarity-prefix slices, and split NFD marks", () => {
      const rejected: Array<[string, string]> = [
        ["The deposit is nonrefundable.", "refundable"],
        ["The deposit is non-refundable.", "refundable"],
        ["Budget: ₹25,000.", "000"],
        ["Budget: ₹25,000.", "25"],
        ["Fee is 12.50%.", "50"],
        ["Fee is 12.50%.", "12"],
        ["Fix the loginpage bug.", "login"],
        ["Build a bakery site.", "a"],
        ["Site for cafe\u0301 brand.", "cafe"],
      ];
      for (const [text, quote] of rejected) {
        const src: Source = { id: "s1", kind: "initial", text, createdAt: T1 };
        expect(isAdequateItemEvidence(span(src, quote), src), `${quote} in ${text}`).toBe(
          false
        );
      }

      const accepted: Array<[string, string]> = [
        ["Support iOS/Android apps.", "iOS"],
        ["Budget: ₹25,000.", "25,000"],
        ["Budget: ₹25,000.", "₹25,000"],
        ["Need appointment-booking.", "booking"],
        ["Export in 4K, please.", "4K"],
        ["Site for cafe\u0301 brand.", "cafe\u0301"],
        ["Full UI polish.", "UI"],
      ];
      for (const [text, quote] of accepted) {
        const src: Source = { id: "s1", kind: "initial", text, createdAt: T1 };
        expect(isAdequateItemEvidence(span(src, quote), src), `${quote} in ${text}`).toBe(
          true
        );
      }
    });
  });

  describe("P5 & E12.1C: Governed ScopeClearance, persistent gates & legacy migration", () => {
    it("blocks topic-relevant unlinked prose, allows clearConditionalScope, and invalidates clearance on title change", () => {
      const s1: Source = { id: "s1", kind: "initial", text: "We need a restaurant website.", createdAt: T1, sequence: 1 };
      const s2: Source = { id: "s2", kind: "reply", text: "Maybe add online ordering if sales go well.", createdAt: T2, sequence: 2 };
      const s3Comp: Source = { id: "s3", kind: "reply", text: "Online ordering is popular with our competitors.", createdAt: T3, sequence: 3 };
      const s4Confirm: Source = { id: "s4", kind: "reply", text: "Sales crossed 2L—definitely include online ordering.", createdAt: NOW, sequence: 4 };

      const proj = baseProject({
        sources: [s1, s2, s3Comp, s4Confirm],
        items: [
          {
            id: "i_order",
            title: "Online ordering",
            description: "Online food ordering",
            provenance: "client-quoted",
            commitment: "confirmed",
            specStatus: "actionable",
            lifecycle: "active",
            reviewStatus: "reviewed",
            evidence: [
              span(s2, "online ordering"),
              span(s3Comp, "Online ordering is popular with our competitors."),
            ],
            linkedDecisionIds: [],
          },
        ],
      });

      // Topic-relevant unlinked prose MUST NOT clear conditional scope.
      const before = compileArtifacts(proj);
      expect(before.ok).toBe(true);
      if (before.ok) {
        expect(before.value.checklist.some((c) => c.itemId === "i_order")).toBe(false);
      }

      // Governed clearConditionalScope with strictly newer clean client confirmation unlocks it.
      const cleared = clearConditionalScope({
        project: proj,
        itemId: "i_order",
        evidence: [span(s4Confirm, "Sales crossed 2L—definitely include online ordering.")],
        now: NOW,
        revisionId: "rev_clr",
      });
      expect(cleared.ok).toBe(true);
      if (cleared.ok) {
        const after = compileArtifacts(cleared.value);
        expect(after.ok).toBe(true);
        if (after.ok) {
          expect(after.value.checklist.some((c) => c.itemId === "i_order")).toBe(true);
        }

        // Material title change invalidates the ScopeClearance snapshot.
        const renamed = updateItemManually({
          project: cleared.value,
          itemId: "i_order",
          patch: { title: "Online ordering with multi-vendor marketplace" },
          now: NOW,
          revisionId: "rev_ren",
        });
        expect(renamed.ok).toBe(true);
        if (renamed.ok) {
          const afterRename = compileArtifacts(renamed.value);
          expect(afterRename.ok).toBe(true);
          if (afterRename.ok) {
            expect(afterRename.value.checklist.some((c) => c.itemId === "i_order")).toBe(false);
          }
        }
      }
    });

    it("prevents ordinary reviewStatus=reviewed from clearing authorization-hold or legacy conditional flags", () => {
      const proj = baseProject({
        reviewFlags: [
          {
            id: "f_adv",
            itemId: "i_budget",
            reason: "Minor formatting note.",
            status: "open",
            kind: "advisory",
          },
          {
            id: "f_auth",
            itemId: "i_budget",
            reason: "Decision stays open: authorization hold.",
            status: "open",
            kind: "authorization-hold",
          },
          {
            id: "f_legacy_cond",
            itemId: "i_budget",
            reason: "Uncertainty detected on budget scope.",
            status: "open",
          },
        ],
      });

      const reviewed = updateItemManually({
        project: proj,
        itemId: "i_budget",
        patch: { reviewStatus: "reviewed" },
        now: NOW,
        revisionId: "rev_review",
      });
      expect(reviewed.ok).toBe(true);
      if (reviewed.ok) {
        expect(reviewed.value.reviewFlags.find((f) => f.id === "f_adv")!.status).toBe("resolved");
        expect(reviewed.value.reviewFlags.find((f) => f.id === "f_auth")!.status).toBe("open");
        expect(reviewed.value.reviewFlags.find((f) => f.id === "f_legacy_cond")!.status).toBe("open");
        const compiled = compileArtifacts(reviewed.value);
        expect(compiled.ok).toBe(true);
        if (compiled.ok) {
          expect(compiled.value.checklist).toHaveLength(0);
        }
      }
    });

    it("migrates legacy schemaVersion 1 projects deterministically without mutating stored JSON", () => {
      const s1: Source = { id: "s1", kind: "initial", text: "Budget is INR 20,000.", createdAt: T1 };
      const s2: Source = { id: "s2", kind: "reply", text: "Looks good.", createdAt: T2 };
      const legacy = baseProject({
        sources: [s2, s1],
        items: [
          {
            id: "i_budget",
            title: "Budget is INR 20,000",
            description: "Confirmed budget.",
            provenance: "client-quoted",
            commitment: "confirmed",
            specStatus: "actionable",
            lifecycle: "active",
            reviewStatus: "reviewed",
            evidence: [span(s1, "Budget is INR 20,000.")],
            linkedDecisionIds: [],
          },
        ],
      });
      const store = makeMemoryStorage();
      const saved = saveProject(legacy, {}, store);
      expect(saved.ok).toBe(true);

      const loaded = loadProject(legacy.id, store);
      expect(loaded.ok).toBe(true);
      if (loaded.ok) {
        // Pure load preserves original stored legacy JSON unchanged.
        expect(loaded.value.sources.every((s) => s.sequence === undefined)).toBe(true);
        const migrated = migrateLegacySourceSequences(loaded.value);
        const map = new Map(migrated.sources.map((s) => [s.id, s.sequence]));
        expect(map.get("s1")).toBe(1);
        expect(map.get("s2")).toBe(2);
        // Idempotent: re-running migration produces identical result.
        expect(migrateLegacySourceSequences(migrated)).toEqual(migrated);
      }

      const imported = importProjectFromJson(JSON.stringify(legacy), store);
      expect(imported.ok).toBe(true);
      if (imported.ok) {
        const migrated = migrateLegacySourceSequences(imported.value.project);
        const map = new Map(migrated.sources.map((s) => [s.id, s.sequence]));
        expect(map.get("s1")).toBe(1);
        expect(map.get("s2")).toBe(2);
      }
    });
  });

  describe("P11A: Semantic provenance on manual updates", () => {
    it("switches provenance to builder-edited on commitment/specStatus changes, preserves client-quoted on review-only", () => {
      const s1: Source = {
        id: "s1",
        kind: "initial",
        text: "Maybe we want a loyalty program.",
        createdAt: T1,
        sequence: 1,
      };
      const proj = baseProject({
        sources: [s1],
        items: [
          {
            id: "i_loyalty",
            title: "Loyalty program",
            description: "Optional points",
            provenance: "client-quoted",
            commitment: "tentative",
            specStatus: "under-specified",
            lifecycle: "active",
            reviewStatus: "pending",
            evidence: [span(s1, "Maybe we want a loyalty program.")],
            linkedDecisionIds: [],
          },
        ],
      });

      const reviewedOnly = updateItemManually({
        project: proj,
        itemId: "i_loyalty",
        patch: { reviewStatus: "reviewed" },
        now: NOW,
        revisionId: "rev_r",
      });
      expect(reviewedOnly.ok).toBe(true);
      if (reviewedOnly.ok) {
        expect(reviewedOnly.value.items[0]!.provenance).toBe("client-quoted");
      }

      const mutCommitment = updateItemManually({
        project: proj,
        itemId: "i_loyalty",
        patch: { commitment: "confirmed", reviewStatus: "reviewed" },
        now: NOW,
        revisionId: "rev_c",
      });
      expect(mutCommitment.ok).toBe(true);
      if (mutCommitment.ok) {
        expect(mutCommitment.value.items[0]!.provenance).toBe("builder-edited");
        const compiled = compileArtifacts(mutCommitment.value);
        expect(compiled.ok).toBe(true);
        if (compiled.ok) {
          expect(compiled.value.checklist).toHaveLength(0);
        }
      }

      const mutSpec = updateItemManually({
        project: proj,
        itemId: "i_loyalty",
        patch: { specStatus: "actionable" },
        now: NOW,
        revisionId: "rev_s",
      });
      expect(mutSpec.ok).toBe(true);
      if (mutSpec.ok) {
        expect(mutSpec.value.items[0]!.provenance).toBe("builder-edited");
      }
    });
  });

  describe("E12.1D — Complete semantic binding, auto-migration, atomic batch & misbinding hold", () => {
    it("automatically normalizes partially migrated source sequences inside commitTransaction", () => {
      const s1: Source = { id: "s1", kind: "initial", text: "Budget is INR 20,000.", createdAt: T1, sequence: 1 };
      const s2: Source = { id: "s2", kind: "reply", text: "Need a contact form.", createdAt: T2 };
      const s3: Source = { id: "s3", kind: "reply", text: "Add gallery.", createdAt: T3 };
      const partial = baseProject({
        sources: [s1, s3, s2],
        items: [
          {
            id: "i_budget",
            title: "Budget is INR 20,000",
            description: "Budget",
            provenance: "client-quoted",
            commitment: "confirmed",
            specStatus: "actionable",
            lifecycle: "active",
            reviewStatus: "pending",
            evidence: [span(s1, "Budget is INR 20,000.")],
            linkedDecisionIds: [],
          },
        ],
      });

      const committed = updateItemManually({
        project: partial,
        itemId: "i_budget",
        patch: { reviewStatus: "reviewed" },
        now: NOW,
        revisionId: "rev_auto_mig",
      });
      expect(committed.ok).toBe(true);
      if (committed.ok) {
        const seqMap = new Map(committed.value.sources.map((s) => [s.id, s.sequence]));
        expect(seqMap.get("s1")).toBe(1);
        expect(seqMap.get("s2")).toBe(2);
        expect(seqMap.get("s3")).toBe(3);
      }
    });

    it("invalidates ScopeClearance on description/commitment/specStatus edits and blocks unrelated linked decisions", () => {
      const s1: Source = { id: "s1", kind: "initial", text: "We need a restaurant website.", createdAt: T1, sequence: 1 };
      const s2: Source = { id: "s2", kind: "reply", text: "Maybe add online ordering if sales go well.", createdAt: T2, sequence: 2 };
      const s3: Source = { id: "s3", kind: "reply", text: "Yes, use navy blue colors.", createdAt: T3, sequence: 3 };
      const s4: Source = { id: "s4", kind: "reply", text: "Sales crossed 2L—definitely include online ordering.", createdAt: NOW, sequence: 4 };

      const proj = baseProject({
        sources: [s1, s2, s3, s4],
        items: [
          {
            id: "i_order",
            title: "Online ordering",
            description: "Food ordering flow",
            provenance: "client-quoted",
            commitment: "confirmed",
            specStatus: "actionable",
            lifecycle: "active",
            reviewStatus: "reviewed",
            evidence: [span(s2, "online ordering")],
            linkedDecisionIds: ["d_color"],
          },
        ],
        decisions: [
          {
            id: "d_color",
            title: "Brand color",
            question: "Which primary color?",
            linkedItemIds: ["i_order"],
            evidence: [span(s3, "Yes, use navy blue colors.")],
            origin: "missing",
            impact: "detail",
            status: "resolved",
            options: [{ id: "o1", label: "Navy blue" }],
            answer: {
              optionId: "o1",
              text: "Navy blue",
              evidence: [span(s3, "Yes, use navy blue colors.")],
            },
          },
        ],
      });

      // Unrelated linked resolved decision MUST NOT clear conditional scope.
      const before = compileArtifacts(proj);
      expect(before.ok).toBe(true);
      if (before.ok) {
        expect(before.value.checklist.some((c) => c.itemId === "i_order")).toBe(false);
      }

      const cleared = clearConditionalScope({
        project: proj,
        itemId: "i_order",
        evidence: [span(s4, "Sales crossed 2L—definitely include online ordering.")],
        now: NOW,
        revisionId: "rev_clr_d",
      });
      expect(cleared.ok).toBe(true);
      if (cleared.ok) {
        expect(
          compileArtifacts(cleared.value).ok &&
            (compileArtifacts(cleared.value) as { ok: true; value: { checklist: Array<{ itemId: string }> } }).value.checklist.some(
              (c) => c.itemId === "i_order"
            )
        ).toBe(true);

        // Changing description invalidates the clearance snapshot (and switches to builder-edited).
        const descMut = updateItemManually({
          project: cleared.value,
          itemId: "i_order",
          patch: { description: "Completely redesigned marketplace checkout" },
          now: NOW,
          revisionId: "rev_desc_mut",
        });
        expect(descMut.ok).toBe(true);
        if (descMut.ok) {
          const compiled = compileArtifacts(descMut.value);
          expect(compiled.ok).toBe(true);
          if (compiled.ok) {
            expect(compiled.value.checklist.some((c) => c.itemId === "i_order")).toBe(false);
          }
        }
      }
    });

    it("applies multiple explicitly bound pending changes atomically in one transaction and rolls back on any failure", () => {
      const s1: Source = { id: "s1", kind: "initial", text: "We need a website.", createdAt: T1, sequence: 1 };
      const s2: Source = { id: "s2", kind: "reply", text: "Maybe add bot and gallery.", createdAt: T2, sequence: 2 };
      const s3: Source = { id: "s3", kind: "reply", text: "Yes, approve both changes.", createdAt: T3, sequence: 3 };
      const sharedEv = span(s3, "Yes, approve both changes.");

      const makeDec = (id: string, target: string): Decision => ({
        id,
        title: `Confirm ${target}`,
        question: `Confirm ${target}?`,
        linkedItemIds: [target],
        evidence: [span(s2, "Maybe add bot and gallery.")],
        origin: "ambiguity",
        impact: "quote-blocking",
        status: "open",
        options: [
          { id: "opt_yes", label: "Yes" },
          { id: "opt_no", label: "No" },
        ],
        answer: null,
        pendingChange: {
          id: `pc_${id}`,
          targetItemId: target,
          acceptOptionId: "opt_yes",
          operation: {
            kind: "revise",
            previous: { commitment: "tentative" },
            next: { commitment: "confirmed" },
          },
          proposalEvidence: [span(s2, "Maybe add bot and gallery.")],
          status: "pending",
        },
      });

      const proj = baseProject({
        sources: [s1, s2, s3],
        items: [
          { id: "i_bot", title: "WhatsApp bot", description: "", provenance: "client-quoted", commitment: "tentative", specStatus: "under-specified", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "We need a website.")], linkedDecisionIds: ["d_bot"] },
          { id: "i_gal", title: "Photo gallery", description: "", provenance: "client-quoted", commitment: "tentative", specStatus: "under-specified", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "We need a website.")], linkedDecisionIds: ["d_gal"] },
        ],
        decisions: [makeDec("d_bot", "i_bot"), makeDec("d_gal", "i_gal")],
      });

      const b1 = buildBuilderAuthorizationBinding({ project: proj, decisionId: "d_bot", evidence: [sharedEv], verifiedAt: NOW });
      const b2 = buildBuilderAuthorizationBinding({ project: proj, decisionId: "d_gal", evidence: [sharedEv], verifiedAt: NOW });
      expect(b1.ok && b2.ok).toBe(true);
      if (!b1.ok || !b2.ok) return;

      // Failure in second approval rolls back ENTIRE batch (no partial commit).
      const failedBatch = applyAuthorizedBatch({
        project: proj,
        approvals: [
          { decisionId: "d_bot", optionId: "opt_yes", text: "Yes, approve both changes.", evidence: [sharedEv], authorizationBinding: b1.value },
          { decisionId: "d_gal", optionId: "opt_yes", text: "Yes, approve both changes.", evidence: [sharedEv], authorizationBinding: { ...b2.value, operationFingerprint: "op:stale" } },
        ],
        now: NOW,
        revisionId: "rev_batch_fail",
      });
      expect(failedBatch.ok).toBe(false);

      // Valid batch commits BOTH atomically with version incremented exactly once.
      const okBatch = applyAuthorizedBatch({
        project: proj,
        approvals: [
          { decisionId: "d_bot", optionId: "opt_yes", text: "Yes, approve both changes.", evidence: [sharedEv], authorizationBinding: b1.value },
          { decisionId: "d_gal", optionId: "opt_yes", text: "Yes, approve both changes.", evidence: [sharedEv], authorizationBinding: b2.value },
        ],
        now: NOW,
        revisionId: "rev_batch_ok",
      });
      expect(okBatch.ok).toBe(true);
      if (okBatch.ok) {
        expect(okBatch.value.version).toBe(proj.version + 1);
        expect(okBatch.value.decisions.filter((d) => d.pendingChange?.status === "applied")).toHaveLength(2);
      }
    });

    it("holds single-decision misbinding ('Yes, the logo looks great.') on a pending budget revision", () => {
      const s1: Source = { id: "s1", kind: "initial", text: "Budget is INR 20,000. We need a website.", createdAt: T1, sequence: 1 };
      const s2: Source = { id: "s2", kind: "reply", text: "Maybe increase budget to INR 25,000.", createdAt: T2, sequence: 2 };
      const s3: Source = { id: "s3", kind: "reply", text: "Yes, the logo looks great.", createdAt: T3 };

      const proj = baseProject({
        sources: [s1, s2],
        items: [
          {
            id: "i_budget",
            title: "Budget is INR 20,000",
            description: "Confirmed budget.",
            provenance: "client-quoted",
            commitment: "confirmed",
            specStatus: "actionable",
            lifecycle: "active",
            reviewStatus: "reviewed",
            evidence: [span(s1, "Budget is INR 20,000.")],
            linkedDecisionIds: ["d_budget"],
          },
        ],
        decisions: [
          {
            id: "d_budget",
            title: "Budget revision",
            question: "Increase budget to INR 25,000?",
            linkedItemIds: ["i_budget"],
            evidence: [span(s2, "Maybe increase budget to INR 25,000.")],
            origin: "ambiguity",
            impact: "quote-blocking",
            status: "open",
            options: [
              { id: "opt_yes", label: "Yes, increase to INR 25,000" },
              { id: "opt_no", label: "No, keep INR 20,000" },
            ],
            answer: null,
            pendingChange: {
              id: "pc_budget",
              targetItemId: "i_budget",
              acceptOptionId: "opt_yes",
              operation: {
                kind: "revise",
                previous: { title: "Budget is INR 20,000" },
                next: { title: "Budget is INR 25,000" },
              },
              proposalEvidence: [span(s2, "Maybe increase budget to INR 25,000.")],
              status: "pending",
            },
          },
        ],
      });

      const prop = buildProposalFromReply({
        project: proj,
        source: s3,
        proposalId: "prop_misbind",
        replyDraft: {
          summary: "Logo feedback",
          newItems: [],
          itemUpdates: [],
          newDecisions: [],
          newRecommendations: [],
          decisionResolutions: [
            {
              targetDecisionId: "d_budget",
              selectedOptionId: "opt_yes",
              customAnswerText: "Yes, the logo looks great.",
              evidenceQuotes: ["Yes, the logo looks great."],
            },
          ],
        },
      });
      expect(prop.ok).toBe(true);
      if (prop.ok) {
        // Proposal carries ONLY an unverified ai-proposal candidate; applyProposal rejects it.
        expect(prop.value.reviewFlags.some((f) => f.kind === "authorization-hold")).toBe(true);
        const autoApply = applyProposal({
          project: proj,
          proposal: prop.value,
          now: NOW,
          revisionId: "rev_misbind_fail",
        });
        expect(autoApply.ok).toBe(false);
        // Existing confirmed budget commitment remains intact (even when an
        // authorization-hold flag is persisted against the pending revision decision).
        const withHoldFlag: ProjectState = {
          ...proj,
          reviewFlags: [
            ...proj.reviewFlags,
            ...prop.value.reviewFlags,
          ],
        };
        const arts = compileArtifacts({
          ...withHoldFlag,
          decisions: withHoldFlag.decisions.map((d) =>
            d.id === "d_budget"
              ? {
                  ...d,
                  options: [
                    { id: "opt_yes", label: "Yes, apply proposed revision" },
                    { id: "opt_no", label: "No, keep original" },
                  ],
                }
              : d
          ),
        });
        expect(arts.ok).toBe(true);
        if (arts.ok) {
          expect(arts.value.checklist.some((c) => c.itemId === "i_budget")).toBe(true);
        }
      }
    });
  });
});
