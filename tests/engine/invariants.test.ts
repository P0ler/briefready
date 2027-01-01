import { describe, expect, it } from "vitest";
import type { Decision, Dependency, ProjectState, Source } from "@/lib/contracts";
import {
  applyProposal,
  buildBuilderAuthorizationBinding,
  buildProposalFromReply,
  compileArtifacts,
  propagateDependencies,
  removeItem,
  reopenDecision,
  resolveDecision,
  updateItemManually,
  updateRecommendationStatus,
  validateProjectState,
  verifyEvidence,
} from "@/lib/engine";
import { RESTAURANT_PROJECT_STATE, SYNTHETIC_CREATED_AT, SYNTHETIC_REPLY_AT } from "../fixtures";

/** Deterministic Mulberry32 PRNG so every generated scenario is reproducible. */
function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, values: readonly T[]): T {
  return values[Math.floor(rng() * values.length)]!;
}

const BASE_SEED = 20261231;

describe("E5.4C seeded invariant testing (engine)", () => {
  it("satisfies evidence span exactness across 300 generated Unicode, repeated, and invalid quote scenarios", () => {
    const rng = makeRng(BASE_SEED + 1);
    const tokens = [
      "online menu",
      "table booking",
      "🍕 delivery",
      "café hours",
      "घर का खाना",
      "WhatsApp",
      "INR 20,000",
      "aa",
    ];
    let scenarios = 0;

    for (let i = 0; i < 300; i++) {
      const parts = Array.from({ length: 4 }, () => pick(rng, tokens));
      const text = `${parts[0]} — ${parts[1]}. ${parts[2]}! ${parts[3]} (aaa).`;
      const source: Source = {
        id: `src_gen_${i}`,
        kind: "initial",
        text,
        createdAt: SYNTHETIC_CREATED_AT,
      };
      const candidateQuote = pick(rng, [
        parts[0]!,
        parts[1]!,
        "aa",
        "",
        "   ",
        "fabricated nonexistent phrase",
        parts[0]!.toUpperCase(),
      ]);

      const result = verifyEvidence(source, [candidateQuote]);
      expect(result.ok, `seed=${BASE_SEED + 1} scenario=${i}`).toBe(true);
      if (!result.ok) continue;

      for (const ev of result.value.verified) {
        expect(source.text.slice(ev.start, ev.end), `scenario=${i}`).toBe(ev.quote);
        expect(ev.start).toBeGreaterThanOrEqual(0);
        expect(ev.end).toBeGreaterThan(ev.start);
        expect(ev.end).toBeLessThanOrEqual(source.text.length);
      }

      if (candidateQuote.trim().length === 0) {
        expect(result.value.verified).toHaveLength(0);
        expect(result.value.unmatchedQuotes).toContain(candidateQuote);
      }

      scenarios++;
    }

    expect(scenarios).toBe(300);
  });

  it("satisfies transaction, state-validity, immutability, and artifact invariants across 300 generated operation sequences", () => {
    const rng = makeRng(BASE_SEED + 2);
    let scenarios = 0;

    for (let run = 0; run < 60; run++) {
      let state: ProjectState = structuredClone(RESTAURANT_PROJECT_STATE);
      let step = 0;

      for (let opIdx = 0; opIdx < 5; opIdx++) {
        step++;
        const op = pick(rng, [
          "review",
          "edit_desc",
          "remove",
          "resolve",
          "reopen",
          "rec",
        ] as const);
        const beforeSnapshot = structuredClone(state);
        const beforeVersion = state.version;
        const now = `2026-12-31T0${Math.min(9, step)}:00:00.000Z`;
        const revisionId = `rev_gen_${run}_${step}`;

        let result;
        if (op === "review") {
          const item = pick(rng, state.items);
          result = updateItemManually({
            project: state,
            itemId: item.id,
            patch: { reviewStatus: "reviewed" },
            now,
            revisionId,
          });
        } else if (op === "edit_desc") {
          const item = pick(rng, state.items);
          result = updateItemManually({
            project: state,
            itemId: item.id,
            patch: { description: `Builder edit ${run}-${step}` },
            now,
            revisionId,
          });
        } else if (op === "remove") {
          const item = pick(rng, state.items);
          result = removeItem({ project: state, itemId: item.id, now, revisionId });
        } else if (op === "resolve") {
          const dec = pick(rng, state.decisions);
          const opt = dec.options.length > 0 ? pick(rng, dec.options) : null;
          result = resolveDecision({
            project: state,
            decisionId: dec.id,
            answer: {
              optionId: opt?.id ?? null,
              text: opt?.label ?? `Custom ${run}-${step}`,
              evidence: [],
            },
            now,
            revisionId,
          });
        } else if (op === "reopen") {
          const dec = pick(rng, state.decisions);
          result = reopenDecision({
            project: state,
            decisionId: dec.id,
            now,
            revisionId,
          });
        } else {
          const rec = pick(rng, state.recommendations);
          const status = pick(rng, ["pending", "accepted", "dismissed"] as const);
          result = updateRecommendationStatus({
            project: state,
            recommendationId: rec.id,
            status,
            now,
            revisionId,
          });
        }

        // Input immutability invariant
        expect(state, `run=${run} step=${step} op=${op}`).toEqual(beforeSnapshot);

        if (result.ok) {
          const next = result.value;
          // No-op operations keep version unchanged; real changes bump by exactly 1
          if (next !== state && next.version !== beforeVersion) {
            expect(next.version).toBe(beforeVersion + 1);
            expect(next.revisions.length).toBe(beforeSnapshot.revisions.length + 1);
          }
          expect(validateProjectState(next).ok).toBe(true);

          // Artifact invariants
          const art1 = compileArtifacts(next);
          const art2 = compileArtifacts(next);
          expect(art1.ok).toBe(true);
          expect(art1).toEqual(art2);
          if (art1.ok) {
            const checklistIds = new Set(art1.value.checklist.map((c) => c.itemId));
            const exclusionIds = new Set(art1.value.exclusions.map((e) => e.itemId));
            for (const cId of checklistIds) {
              const item = next.items.find((i) => i.id === cId)!;
              expect(item.lifecycle).toBe("active");
              expect(item.reviewStatus).toBe("reviewed");
              expect(item.commitment).toBe("confirmed");
              expect(item.provenance).toBe("client-quoted");
              expect(exclusionIds.has(cId)).toBe(false);
            }
            for (const q of art1.value.questions) {
              const dec = next.decisions.find((d) => d.id === q.decisionId)!;
              expect(dec.status).toBe("open");
            }
          }

          state = next;
        }

        scenarios++;
      }
    }

    expect(scenarios).toBe(300);
  });

  it("satisfies DecisionGraph convergence, idempotency, and unanswered-trigger invariants across 250 generated graphs", () => {
    const rng = makeRng(BASE_SEED + 3);
    let scenarios = 0;

    for (let i = 0; i < 250; i++) {
      const decisions: Decision[] = ["d1", "d2", "d3", "d4"].map((id) => ({
        id,
        title: `Decision ${id}`,
        question: `Question ${id}?`,
        linkedItemIds: [],
        evidence: [],
        origin: "missing",
        impact: pick(rng, ["quote-blocking", "effort-shaping", "detail"] as const),
        status: "open",
        options: [
          { id: `${id}_a`, label: "A" },
          { id: `${id}_b`, label: "B" },
        ],
        answer: null,
      }));

      // Randomly answer some decisions
      for (const dec of decisions) {
        if (rng() < 0.5) {
          const opt = pick(rng, dec.options);
          dec.status = "resolved";
          dec.answer = { optionId: opt.id, text: opt.label, evidence: [] };
        }
      }

      // Acyclic DAG edges strictly forward: d1 -> d2/d3/d4, d2 -> d3/d4, d3 -> d4
      const dependencies: Dependency[] = [];
      for (let a = 0; a < decisions.length; a++) {
        for (let b = a + 1; b < decisions.length; b++) {
          if (rng() < 0.45) {
            const trigger = decisions[a]!;
            const target = decisions[b]!;
            dependencies.push({
              id: `dep_${i}_${a}_${b}`,
              triggerDecisionId: trigger.id,
              condition: {
                operator: pick(rng, ["equals", "not-equals"] as const),
                optionId: pick(rng, trigger.options).id,
              },
              effects: [
                {
                  targetType: "decision",
                  targetId: target.id,
                  action: pick(rng, ["activate", "deactivate"] as const),
                },
              ],
            });
          }
        }
      }

      const state: ProjectState = {
        ...RESTAURANT_PROJECT_STATE,
        items: [],
        reviewFlags: [],
        revisions: [],
        decisions,
        dependencies,
      };

      const first = propagateDependencies(state);
      expect(first.ok, `graph=${i}`).toBe(true);
      if (!first.ok) continue;

      const second = propagateDependencies(first.value);
      expect(second.ok, `graph=${i}`).toBe(true);
      if (!second.ok) continue;

      // Idempotency invariant
      expect(second.value, `graph=${i}`).toEqual(first.value);
      expect(validateProjectState(first.value).ok).toBe(true);
      scenarios++;
    }

    expect(scenarios).toBe(250);
  });

  it("evaluates multi-turn clarification workflow: resolving the generated confirmation decision does NOT automatically apply the proposed budget revision", () => {
    const budgetText = "Budget is INR 20,000.";
    const initText = `We need a restaurant website. ${budgetText}`;
    const baseState: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      sources: [
        {
          id: "src_mt_init",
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
              sourceId: "src_mt_init",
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

    const replySource: Source = {
      id: "src_mt_reply",
      kind: "reply",
      text: "Maybe we could increase the budget to INR 25,000.",
      createdAt: SYNTHETIC_REPLY_AT,
    };

    const built = buildProposalFromReply({
      project: baseState,
      source: replySource,
      replyDraft: {
        summary: "Maybe increase budget",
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
      proposalId: "prop_mt_1",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const applied = applyProposal({
      project: baseState,
      proposal: built.value,
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_mt_1",
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const confirmDecision = applied.value.decisions.find((d) =>
      d.title.includes("Confirm proposed revision")
    );
    expect(confirmDecision).toBeDefined();
    expect(confirmDecision?.pendingChange?.status).toBe("pending");
    if (!confirmDecision) return;

    const applyOption = confirmDecision.options.find((o) =>
      o.label.toLowerCase().includes("apply")
    )!;

    // 1. Freelancer selecting accept WITHOUT client confirmation evidence must be rejected
    const noEvidence = resolveDecision({
      project: applied.value,
      decisionId: confirmDecision.id,
      answer: {
        optionId: applyOption.id,
        text: applyOption.label,
        evidence: [],
      },
      now: "2026-12-31T08:00:00.000Z",
      revisionId: "rev_mt_no_ev",
    });
    expect(noEvidence.ok).toBe(false);
    if (!noEvidence.ok) expect(noEvidence.error.code).toBe("EVIDENCE_NOT_FOUND");

    // 2. Subsequent definitive client confirmation applies the deferred change atomically
    const confirmText = "Yes, increase the budget to INR 25,000.";
    const withConfirmSource: ProjectState = {
      ...applied.value,
      sources: [
        ...applied.value.sources,
        {
          id: "src_mt_confirm",
          kind: "reply",
          text: confirmText,
          createdAt: "2026-12-31T08:00:00.000Z",
        },
      ],
    };

    const mtEvidence = [
      {
        sourceId: "src_mt_confirm",
        quote: confirmText,
        start: 0,
        end: confirmText.length,
      },
    ];
    const mtBinding = buildBuilderAuthorizationBinding({
      project: withConfirmSource,
      decisionId: confirmDecision.id,
      evidence: mtEvidence,
      verifiedAt: "2026-12-31T08:00:00.000Z",
    });
    expect(mtBinding.ok).toBe(true);
    if (!mtBinding.ok) return;
    const resolved = resolveDecision({
      project: withConfirmSource,
      decisionId: confirmDecision.id,
      answer: {
        optionId: applyOption.id,
        text: confirmText,
        evidence: mtEvidence,
        authorizationBinding: mtBinding.value,
      },
      now: "2026-12-31T08:00:00.000Z",
      revisionId: "rev_mt_2",
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;

    const afterBudget = resolved.value.items.find((i) => i.id === "item_budget")!;
    expect(afterBudget.title).toBe("Budget is INR 25,000.");
    expect(afterBudget.provenance).toBe("client-quoted");
    expect(afterBudget.reviewStatus).toBe("pending");
    const afterDec = resolved.value.decisions.find((d) => d.id === confirmDecision.id)!;
    expect(afterDec.pendingChange?.status).toBe("applied");
    expect(resolved.value.version).toBe(withConfirmSource.version + 1);
  });
});
