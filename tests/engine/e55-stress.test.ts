import { describe, expect, it } from "vitest";
import type { Decision, Dependency, Item, ProjectState, Source } from "@/lib/contracts";
import {
  applyProposal,
  authorizeProposalPendingChanges,
  buildProposalFromReply,
  compileArtifacts,
  propagateDependencies,
  reopenDecision,
  resolveDecision,
  validateProjectState,
  validateProposal,
} from "@/lib/engine";
import { exportProjectToJson, importProjectFromJson } from "@/lib/storage";
import {
  RESTAURANT_PROJECT_STATE,
  SYNTHETIC_CREATED_AT,
  SYNTHETIC_REPLY_AT,
} from "../fixtures";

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

function makeLargeProject(size: number): ProjectState {
  const sourceText = "Feature block Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa.";
  const source: Source = {
    id: "src_perf_1",
    kind: "initial",
    text: sourceText,
    createdAt: SYNTHETIC_CREATED_AT,
  };
  const items: Item[] = Array.from({ length: size }, (_, i) => ({
    id: `item_${i}`,
    title: `Requirement ${i}`,
    description: `Synthetic description ${i}`,
    provenance: "client-quoted",
    commitment: i % 3 === 0 ? "confirmed" : i % 3 === 1 ? "tentative" : "excluded",
    specStatus: i % 2 === 0 ? "actionable" : "under-specified",
    lifecycle: "active",
    reviewStatus: i % 2 === 0 ? "reviewed" : "pending",
    evidence: [{ sourceId: "src_perf_1", quote: "Feature block", start: 0, end: 13 }],
    linkedDecisionIds: [],
  }));
  const decisions: Decision[] = Array.from({ length: Math.max(4, Math.floor(size / 2)) }, (_, i) => ({
    id: `dec_${i}`,
    title: `Decision ${i}`,
    question: `Question ${i}?`,
    linkedItemIds: [],
    evidence: [],
    origin: "missing",
    impact: i % 3 === 0 ? "quote-blocking" : i % 3 === 1 ? "effort-shaping" : "detail",
    status: "open",
    options: [
      { id: `dec_${i}_a`, label: "Option A" },
      { id: `dec_${i}_b`, label: "Option B" },
    ],
    answer: null,
  }));
  const dependencies: Dependency[] = [];
  for (let i = 0; i < decisions.length - 1; i++) {
    dependencies.push({
      id: `dep_${i}`,
      triggerDecisionId: decisions[i]!.id,
      condition: { operator: "equals", optionId: `dec_${i}_a` },
      effects: [{ targetType: "decision", targetId: decisions[i + 1]!.id, action: "activate" }],
    });
  }
  return {
    schemaVersion: 1,
    id: `proj_perf_${size}`,
    title: `Perf Project N=${size}`,
    version: 1,
    createdAt: SYNTHETIC_CREATED_AT,
    updatedAt: SYNTHETIC_CREATED_AT,
    sources: [source],
    items,
    decisions,
    dependencies,
    recommendations: [],
    revisions: [],
    reviewFlags: [],
  };
}

function medianMs(fn: () => void, runs = 5): number {
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    fn();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return Number(times[Math.floor(runs / 2)]!.toFixed(2));
}

describe("E5.5 stress testing & performance measurements", () => {
  it("completes deferred withdrawal end-to-end through buildProposalFromReply and applyProposal", () => {
    const maybeDropSource: Source = {
      id: "src_e55_maybe_drop",
      kind: "reply",
      text: "Maybe we should drop the table booking form.",
      createdAt: SYNTHETIC_REPLY_AT,
    };
    const p1 = buildProposalFromReply({
      project: RESTAURANT_PROJECT_STATE,
      source: maybeDropSource,
      replyDraft: {
        summary: "Tentative withdrawal",
        newItems: [],
        itemUpdates: [
          {
            targetItemId: "item_booking",
            supersede: true,
            evidenceQuotes: ["Maybe we should drop the table booking form"],
          },
        ],
        decisionResolutions: [],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_e55_drop_1",
    });
    expect(p1.ok).toBe(true);
    if (!p1.ok) return;

    const s1 = applyProposal({
      project: RESTAURANT_PROJECT_STATE,
      proposal: p1.value,
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_e55_drop_1",
    });
    expect(s1.ok).toBe(true);
    if (!s1.ok) return;

    const dec = s1.value.decisions.find((d) => d.pendingChange)!;
    expect(dec.pendingChange?.operation.kind).toBe("supersede");
    expect(s1.value.items.find((i) => i.id === "item_booking")?.lifecycle).toBe("active");

    const confirmSource: Source = {
      id: "src_e55_confirm_drop",
      kind: "reply",
      text: "Yes, remove the table booking form.",
      createdAt: "2026-12-31T08:00:00.000Z",
    };
    const p2 = buildProposalFromReply({
      project: s1.value,
      source: confirmSource,
      replyDraft: {
        summary: "Confirm withdrawal",
        newItems: [],
        itemUpdates: [],
        decisionResolutions: [
          {
            targetDecisionId: dec.id,
            selectedOptionId: dec.pendingChange!.acceptOptionId,
            customAnswerText: "Yes, remove it.",
            evidenceQuotes: ["Yes, remove the table booking form"],
          },
        ],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: "prop_e55_drop_2",
    });
    expect(p2.ok).toBe(true);
    if (!p2.ok) return;

    const p2Auth = authorizeProposalPendingChanges({
      project: s1.value,
      proposal: p2.value,
      decisionIds: [dec.id],
      verifiedAt: "2026-12-31T08:00:00.000Z",
    });
    expect(p2Auth.ok).toBe(true);
    if (!p2Auth.ok) return;
    const s2 = applyProposal({
      project: s1.value,
      proposal: p2Auth.value,
      now: "2026-12-31T08:00:00.000Z",
      revisionId: "rev_e55_drop_2",
    });
    expect(s2.ok).toBe(true);
    if (!s2.ok) return;

    expect(s2.value.items.find((i) => i.id === "item_booking")?.lifecycle).toBe("superseded");
    expect(s2.value.decisions.find((d) => d.id === dec.id)?.pendingChange?.status).toBe("applied");

    // Reopening after applied withdrawal must NOT reactivate the superseded item
    const reopened = reopenDecision({
      project: s2.value,
      decisionId: dec.id,
      now: "2026-12-31T09:00:00.000Z",
      revisionId: "rev_e55_reopen_after",
    });
    expect(reopened.ok).toBe(true);
    if (reopened.ok) {
      expect(reopened.value.items.find((i) => i.id === "item_booking")?.lifecycle).toBe("superseded");
    }
  });

  it("handles 10 successive client revisions on the same requirement preserving history and validity", () => {
    let state: ProjectState = structuredClone(RESTAURANT_PROJECT_STATE);
    for (let i = 1; i <= 10; i++) {
      const text = `Please update menu version ${i} with specials.`;
      const source: Source = {
        id: `src_seq_${i}`,
        kind: "reply",
        text,
        createdAt: `2026-12-31T0${Math.min(9, i - 1)}:1${i % 10}:00.000Z`,
      };
      const prop = buildProposalFromReply({
        project: state,
        source,
        replyDraft: {
          summary: `Menu revision ${i}`,
          newItems: [],
          itemUpdates: [
            {
              targetItemId: "item_menu",
              title: `Online menu v${i}`,
              evidenceQuotes: [text],
            },
          ],
          decisionResolutions: [],
          newDecisions: [],
          newRecommendations: [],
        },
        proposalId: `prop_seq_${i}`,
      });
      expect(prop.ok).toBe(true);
      if (!prop.ok) return;

      const applied = applyProposal({
        project: state,
        proposal: prop.value,
        now: source.createdAt,
        revisionId: `rev_seq_${i}`,
      });
      expect(applied.ok).toBe(true);
      if (!applied.ok) return;

      state = applied.value;
      expect(state.items.find((it) => it.id === "item_menu")?.provenance).toBe("client-quoted");
      expect(validateProjectState(state).ok).toBe(true);
    }

    expect(state.version).toBe(11);
    expect(state.sources).toHaveLength(11);
    expect(state.items.find((it) => it.id === "item_menu")?.evidence).toHaveLength(11);
  });

  it("converges idempotently across 50 seeded 12-node chained DecisionGraph networks", () => {
    const rng = makeRng(20261255);
    for (let run = 0; run < 50; run++) {
      const decisions: Decision[] = Array.from({ length: 12 }, (_, i) => ({
        id: `d_${i}`,
        title: `D${i}`,
        question: `Q${i}?`,
        linkedItemIds: [],
        evidence: [],
        origin: "missing",
        impact: "detail",
        status: i % 3 === 0 ? "resolved" : "open",
        options: [
          { id: `d_${i}_a`, label: "A" },
          { id: `d_${i}_b`, label: "B" },
        ],
        answer:
          i % 3 === 0
            ? { optionId: rng() < 0.5 ? `d_${i}_a` : `d_${i}_b`, text: "Ans", evidence: [] }
            : null,
      }));
      const dependencies: Dependency[] = [];
      for (let i = 0; i < 11; i++) {
        dependencies.push({
          id: `dep_chain_${i}`,
          triggerDecisionId: `d_${i}`,
          condition: {
            operator: rng() < 0.5 ? "equals" : "not-equals",
            optionId: rng() < 0.5 ? `d_${i}_a` : `d_${i}_b`,
          },
          effects: [
            {
              targetType: "decision",
              targetId: `d_${i + 1}`,
              action: rng() < 0.5 ? "activate" : "deactivate",
            },
          ],
        });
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
      expect(first.ok, `run=${run}`).toBe(true);
      if (!first.ok) continue;
      const second = propagateDependencies(first.value);
      expect(second.ok, `run=${run}`).toBe(true);
      if (!second.ok) continue;
      expect(second.value, `run=${run}`).toEqual(first.value);

      // Test reversal on root node d_0
      const reversed = resolveDecision({
        project: first.value,
        decisionId: "d_0",
        answer: { optionId: "d_0_b", text: "B", evidence: [] },
        now: SYNTHETIC_REPLY_AT,
        revisionId: `rev_chain_${run}`,
      });
      expect(reversed.ok, `run=${run}`).toBe(true);
    }
  });

  it("records preliminary median performance measurements across increasing project sizes", () => {
    const sizes = [20, 100, 300];
    const rows = sizes.map((size) => {
      const proj = makeLargeProject(size);
      const replySource: Source = {
        id: "src_perf_reply",
        kind: "reply",
        text: "Add requirement extra.",
        createdAt: SYNTHETIC_REPLY_AT,
      };
      const prop = {
        id: "prop_perf",
        projectId: proj.id,
        baseVersion: proj.version,
        source: replySource,
        changes: [],
        reviewFlags: [],
      };
      return {
        size,
        decisions: proj.decisions.length,
        validateMs: medianMs(() => {
          validateProjectState(proj);
        }),
        compileMs: medianMs(() => {
          compileArtifacts(proj);
        }),
        propagateMs: medianMs(() => {
          propagateDependencies(proj);
        }),
        validateProposalMs: medianMs(() => {
          validateProposal({ project: proj, proposal: prop });
        }),
        exportImportMs: medianMs(() => {
          const exp = exportProjectToJson(proj);
          if (exp.ok) importProjectFromJson(exp.value);
        }),
      };
    });
    console.table(rows);
    expect(rows).toHaveLength(3);
  });
});
