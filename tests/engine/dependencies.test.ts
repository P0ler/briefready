import { describe, expect, it } from "vitest";
import type { ProjectState } from "@/lib/contracts";
import {
  isConditionSatisfied,
  propagateDependencies,
  resolveDecision,
} from "@/lib/engine";
import { RESTAURANT_PROJECT_STATE, SYNTHETIC_REPLY_AT } from "../fixtures";

function buildOrderingGraphState(): ProjectState {
  return {
    ...RESTAURANT_PROJECT_STATE,
    decisions: [
      RESTAURANT_PROJECT_STATE.decisions[0]!,
      {
        id: "dec_payment_provider",
        title: "Payment gateway provider",
        question: "Which online payment gateway should we integrate?",
        linkedItemIds: ["item_ordering_gateway"],
        evidence: [],
        origin: "missing",
        impact: "quote-blocking",
        status: "open",
        options: [
          { id: "opt_razorpay", label: "Razorpay" },
          { id: "opt_stripe", label: "Stripe" },
        ],
        answer: null,
      },
      {
        id: "dec_print_specs",
        title: "Print menu specs",
        question: "What print specs are needed?",
        linkedItemIds: [],
        evidence: [],
        origin: "missing",
        impact: "effort-shaping",
        status: "open",
        options: [{ id: "opt_cmyk", label: "CMYK" }],
        answer: null,
      },
    ],
    dependencies: [
      {
        id: "dep_online_activates_gateway",
        triggerDecisionId: "dec_ordering_method",
        condition: { operator: "equals", optionId: "opt_online_pay" },
        effects: [
          { targetType: "item", targetId: "item_ordering_gateway", action: "activate" },
          { targetType: "decision", targetId: "dec_payment_provider", action: "activate" },
        ],
      },
      {
        id: "dep_whatsapp_deactivates_gateway",
        triggerDecisionId: "dec_ordering_method",
        condition: { operator: "not-equals", optionId: "opt_online_pay" },
        effects: [
          { targetType: "item", targetId: "item_ordering_gateway", action: "deactivate" },
          { targetType: "decision", targetId: "dec_payment_provider", action: "deactivate" },
        ],
      },
    ],
  };
}

describe("DecisionGraph propagateDependencies", () => {
  it("does not satisfy equals or not-equals conditions when trigger is unanswered", () => {
    const state = buildOrderingGraphState();
    const notEqualsDep = state.dependencies[1]!;
    expect(isConditionSatisfied(notEqualsDep, state.decisions)).toBe(false);
    expect(isConditionSatisfied(state.dependencies[0]!, state.decisions)).toBe(false);
  });

  it("deactivates checkout decision on WhatsApp ordering and reactivates on website ordering", () => {
    const initial = buildOrderingGraphState();
    const toWhatsapp = resolveDecision({
      project: initial,
      decisionId: "dec_ordering_method",
      answer: { optionId: "opt_whatsapp", text: "WhatsApp ordering", evidence: [] },
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_wa",
    });
    expect(toWhatsapp.ok).toBe(true);
    if (!toWhatsapp.ok) return;

    expect(
      toWhatsapp.value.decisions.find((d) => d.id === "dec_payment_provider")?.status
    ).toBe("deactivated");
    expect(
      toWhatsapp.value.items.find((i) => i.id === "item_ordering_gateway")?.lifecycle
    ).toBe("inactive");

    // Change answer to online payment checkout -> reevaluates affected decision & item
    const toOnline = resolveDecision({
      project: toWhatsapp.value,
      decisionId: "dec_ordering_method",
      answer: { optionId: "opt_online_pay", text: "Online payment", evidence: [] },
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_online",
    });
    expect(toOnline.ok).toBe(true);
    if (!toOnline.ok) return;

    expect(
      toOnline.value.decisions.find((d) => d.id === "dec_payment_provider")?.status
    ).toBe("open");
    const gateway = toOnline.value.items.find((i) => i.id === "item_ordering_gateway");
    expect(gateway?.lifecycle).toBe("active");
    // Activating an item never promotes commitment to confirmed
    expect(gateway?.commitment).toBe("tentative");

    // Traceable dependency-driven changes recorded in revision
    const lastRev = toOnline.value.revisions[toOnline.value.revisions.length - 1]!;
    expect(lastRev.changes.some((c) => c.type === "update_item")).toBe(true);
    expect(lastRev.changes.some((c) => c.type === "update_decision")).toBe(true);
  });

  it("never reactivates superseded items and resolves conflicts with deactivate winning", () => {
    const base = buildOrderingGraphState();
    const state: ProjectState = {
      ...base,
      items: base.items.map((item) =>
        item.id === "item_ordering_gateway"
          ? { ...item, lifecycle: "superseded" as const }
          : item
      ),
      decisions: base.decisions.map((d) =>
        d.id === "dec_ordering_method"
          ? {
              ...d,
              status: "resolved" as const,
              answer: { optionId: "opt_online_pay", text: "Online", evidence: [] },
            }
          : d
      ),
      dependencies: [
        ...base.dependencies,
        {
          id: "dep_conflict_deactivate",
          triggerDecisionId: "dec_ordering_method",
          condition: { operator: "equals", optionId: "opt_online_pay" },
          effects: [
            { targetType: "decision", targetId: "dec_payment_provider", action: "deactivate" },
          ],
        },
      ],
    };

    const result = propagateDependencies(state);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Superseded stays superseded
    expect(
      result.value.items.find((i) => i.id === "item_ordering_gateway")?.lifecycle
    ).toBe("superseded");
    // Deactivate wins over activate on conflict
    expect(
      result.value.decisions.find((d) => d.id === "dec_payment_provider")?.status
    ).toBe("deactivated");
    expect(result.warnings.some((w) => /conflicting/i.test(w))).toBe(true);
  });

  it("detects cyclic dependencies and rejects them", () => {
    const cyclic: ProjectState = {
      ...buildOrderingGraphState(),
      dependencies: [
        {
          id: "dep_a_to_b",
          triggerDecisionId: "dec_ordering_method",
          condition: { operator: "equals", optionId: "opt_online_pay" },
          effects: [
            { targetType: "decision", targetId: "dec_payment_provider", action: "activate" },
          ],
        },
        {
          id: "dep_b_to_a",
          triggerDecisionId: "dec_payment_provider",
          condition: { operator: "equals", optionId: "opt_razorpay" },
          effects: [
            { targetType: "decision", targetId: "dec_ordering_method", action: "deactivate" },
          ],
        },
      ],
    };

    const result = propagateDependencies(cyclic);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("DEPENDENCY_CYCLE");
    }
  });

  it("reopens a resolved dependent decision when a trigger rule newly applies", () => {
    const base = buildOrderingGraphState();
    const withReopen: ProjectState = {
      ...base,
      decisions: base.decisions.map((d) =>
        d.id === "dec_ordering_method"
          ? {
              ...d,
              status: "resolved" as const,
              answer: { optionId: "opt_online_pay", text: "Online", evidence: [] },
            }
          : d.id === "dec_payment_provider"
            ? {
                ...d,
                status: "resolved" as const,
                answer: { optionId: "opt_razorpay", text: "Razorpay", evidence: [] },
              }
            : d
      ),
      dependencies: [
        {
          id: "dep_reopen_provider",
          triggerDecisionId: "dec_ordering_method",
          condition: { operator: "equals", optionId: "opt_whatsapp" },
          effects: [
            { targetType: "decision", targetId: "dec_payment_provider", action: "reopen" },
          ],
        },
      ],
    };

    const updated = resolveDecision({
      project: withReopen,
      decisionId: "dec_ordering_method",
      answer: { optionId: "opt_whatsapp", text: "Switched to WhatsApp", evidence: [] },
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_reopen",
    });

    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    const provider = updated.value.decisions.find((d) => d.id === "dec_payment_provider");
    expect(provider?.status).toBe("open");
    expect(provider?.answer).toBeNull();
  });

  it("is idempotent on unchanged state", () => {
    const state = buildOrderingGraphState();
    const first = propagateDependencies(state);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = propagateDependencies(first.value);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value).toEqual(first.value);
  });

  it("does not reactivate an item or decision that was manually deactivated independently of dependency rules", () => {
    const base = buildOrderingGraphState();
    const state: ProjectState = {
      ...base,
      items: [
        ...base.items,
        {
          id: "item_manual_inactive",
          title: "Manually paused feature",
          description: "Paused by builder outside dependency rules.",
          provenance: "builder-edited",
          commitment: "tentative",
          specStatus: "actionable",
          lifecycle: "inactive",
          reviewStatus: "pending",
          evidence: [],
          linkedDecisionIds: [],
        },
      ],
      decisions: [
        ...base.decisions,
        {
          id: "dec_manual_inactive",
          title: "Manually deactivated question",
          question: "Not governed by any dependency rule?",
          linkedItemIds: [],
          evidence: [],
          origin: "missing",
          impact: "detail",
          status: "deactivated",
          options: [],
          answer: null,
        },
      ],
    };

    const result = propagateDependencies(state);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(
      result.value.items.find((i) => i.id === "item_manual_inactive")?.lifecycle
    ).toBe("inactive");
    expect(
      result.value.decisions.find((d) => d.id === "dec_manual_inactive")?.status
    ).toBe("deactivated");
  });
});
