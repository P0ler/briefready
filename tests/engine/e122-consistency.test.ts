import { describe, expect, it } from "vitest";
import type {
  Decision,
  Dependency,
  Evidence,
  Item,
  ProjectState,
  Source,
} from "@/lib/contracts";
import {
  compileArtifacts,
  getItemConflictStatus,
  reactivateItemManually,
  reopenDecision,
  resolveDecision,
} from "@/lib/engine";
import { importProjectFromJson } from "@/lib/storage";

const T1 = "2027-01-01T09:00:00.000Z";
const T2 = "2027-01-01T09:10:00.000Z";
const T3 = "2027-01-01T09:20:00.000Z";
const NOW = "2027-01-01T10:00:00.000Z";

function span(source: Source, quote: string): Evidence {
  const start = source.text.indexOf(quote);
  if (start === -1) throw new Error(`Quote not found: "${quote}"`);
  return { sourceId: source.id, quote, start, end: start + quote.length };
}

function makeProject(overrides: Partial<ProjectState> = {}): ProjectState {
  const s1: Source = {
    id: "s1",
    kind: "initial",
    text: "Launch by Feb 20. Actually deadline March 15. Budget 1.5 lakh or 80,000. ₹25,000 all-inclusive vs ₹25,000 + 18% GST. Appointment booking with SMS or WhatsApp reminders.",
    createdAt: T1,
    sequence: 1,
  };
  return {
    schemaVersion: 1,
    id: "proj_e122",
    title: "E12.2 Consistency Project",
    version: 1,
    createdAt: T1,
    updatedAt: T1,
    sources: [s1],
    items: [],
    decisions: [],
    dependencies: [],
    recommendations: [],
    reviewFlags: [],
    revisions: [{ id: "rev_1", sourceId: "s1", createdAt: T1, summary: "Init", changes: [] }],
    ...overrides,
  };
}

describe("E12.2 — Generalized Conflicts, Dependency Lifecycle & Import Integrity", () => {
  it("isolates conflicting deadlines, Indian shorthand, and GST terms while keeping 1-to-1 parent scope confirmed (P2/P13)", () => {
    const base = makeProject();
    const s1 = base.sources[0]!;
    const proj: ProjectState = {
      ...base,
      items: [
        { id: "i_feb", title: "Launch deadline Feb 20", description: "", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "Launch by Feb 20")], linkedDecisionIds: ["d_deadline"] },
        { id: "i_mar", title: "Launch deadline March 15", description: "", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "deadline March 15")], linkedDecisionIds: ["d_deadline"] },
        { id: "i_15l", title: "Budget 1.5 lakh", description: "", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "1.5 lakh")], linkedDecisionIds: ["d_b1"] },
        { id: "i_80k", title: "Budget 80,000", description: "", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "80,000")], linkedDecisionIds: ["d_b1"] },
        { id: "i_incl", title: "₹25,000 all-inclusive", description: "Includes GST", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "₹25,000 all-inclusive")], linkedDecisionIds: ["d_tax"] },
        { id: "i_excl", title: "₹25,000 + 18% GST", description: "Excludes GST", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "₹25,000 + 18% GST")], linkedDecisionIds: ["d_tax"] },
        { id: "i_booking", title: "Appointment booking", description: "Patients book slots", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "Appointment booking")], linkedDecisionIds: ["d_rem"] },
      ],
      decisions: [
        { id: "d_deadline", title: "Deadline conflict", question: "Feb 20 or March 15?", linkedItemIds: ["i_feb", "i_mar"], evidence: [span(s1, "Launch by Feb 20")], origin: "tension", impact: "quote-blocking", status: "open", options: [{ id: "o_feb", label: "Feb 20" }, { id: "o_mar", label: "March 15" }], answer: null },
        { id: "d_b1", title: "Budget conflict", question: "1.5 lakh or 80,000?", linkedItemIds: ["i_15l", "i_80k"], evidence: [span(s1, "1.5 lakh")], origin: "tension", impact: "quote-blocking", status: "open", options: [{ id: "o_15l", label: "1.5 lakh" }, { id: "o_80k", label: "80,000" }], answer: null },
        { id: "d_tax", title: "Tax inclusion", question: "All-inclusive or +18% GST?", linkedItemIds: ["i_incl", "i_excl"], evidence: [span(s1, "₹25,000 all-inclusive")], origin: "tension", impact: "quote-blocking", status: "open", options: [{ id: "o_incl", label: "all-inclusive" }, { id: "o_excl", label: "18% GST" }], answer: null },
        { id: "d_rem", title: "Reminder channel", question: "SMS or WhatsApp?", linkedItemIds: ["i_booking"], evidence: [span(s1, "SMS or WhatsApp reminders")], origin: "ambiguity", impact: "effort-shaping", status: "open", options: [{ id: "o_sms", label: "SMS" }, { id: "o_wa", label: "WhatsApp" }], answer: null },
      ],
    };

    const compiled = compileArtifacts(proj);
    expect(compiled.ok).toBe(true);
    if (compiled.ok) {
      expect(compiled.value.checklist.map((c) => c.itemId)).toEqual(["i_booking"]);
    }

    // Resolving deadline in favor of March 15 marks Feb 20 as superseded (losing commitment stays excluded).
    const resolved = resolveDecision({
      project: proj,
      decisionId: "d_deadline",
      answer: { optionId: "o_mar", text: "March 15", evidence: [span(s1, "deadline March 15")] },
      now: NOW,
      revisionId: "rev_dl",
    });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      const feb = resolved.value.items.find((i) => i.id === "i_feb")!;
      const mar = resolved.value.items.find((i) => i.id === "i_mar")!;
      expect(getItemConflictStatus(feb, resolved.value)).toBe("superseded");
      expect(getItemConflictStatus(mar, resolved.value)).toBe("none");
      const afterCompile = compileArtifacts(resolved.value);
      expect(afterCompile.ok).toBe(true);
      if (afterCompile.ok) {
        const ids = afterCompile.value.checklist.map((c) => c.itemId);
        expect(ids).toContain("i_mar");
        expect(ids).not.toContain("i_feb");
      }
    }
  });

  it("emits warnings on upstream reopen, warns on manual-deactivation conflicts, and governs manual reactivation (P9/P14)", () => {
    const s1: Source = { id: "s1", kind: "initial", text: "Maybe add e-commerce with Razorpay.", createdAt: T1, sequence: 1 };
    const s2: Source = { id: "s2", kind: "reply", text: "Yes, add e-commerce. Use Razorpay.", createdAt: T2, sequence: 2 };
    const dEcom: Decision = { id: "d_ecom", title: "Include e-commerce?", question: "Include e-commerce?", linkedItemIds: ["i_cart"], evidence: [span(s1, "Maybe add e-commerce")], origin: "missing", impact: "quote-blocking", status: "open", options: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }], answer: null };
    const dGw: Decision = { id: "d_gw", title: "Payment gateway", question: "Which gateway?", linkedItemIds: [], evidence: [span(s1, "Razorpay")], origin: "missing", impact: "effort-shaping", status: "open", options: [{ id: "rp", label: "Razorpay" }, { id: "st", label: "Stripe" }], answer: null };
    const dep: Dependency = { id: "dep_ecom", triggerDecisionId: "d_ecom", condition: { operator: "equals", optionId: "yes" }, effects: [{ targetType: "item", targetId: "i_cart", action: "activate" }, { targetType: "decision", targetId: "d_gw", action: "activate" }] };
    const cart: Item = { id: "i_cart", title: "Shopping cart", description: "", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "inactive", reviewStatus: "reviewed", evidence: [span(s2, "Yes, add e-commerce")], linkedDecisionIds: ["d_ecom"] };

    let proj = makeProject({ sources: [s1, s2], items: [cart], decisions: [dEcom, dGw], dependencies: [dep] });
    const r1 = resolveDecision({ project: proj, decisionId: "d_ecom", answer: { optionId: "yes", text: "Yes", evidence: [span(s2, "Yes, add e-commerce")] }, now: T2, revisionId: "rev_2" });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    proj = r1.value;
    const r2 = resolveDecision({ project: proj, decisionId: "d_gw", answer: { optionId: "rp", text: "Razorpay", evidence: [span(s2, "Use Razorpay")] }, now: T3, revisionId: "rev_3" });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    proj = r2.value;

    const reopened = reopenDecision({ project: proj, decisionId: "d_ecom", now: NOW, revisionId: "rev_4" });
    expect(reopened.ok).toBe(true);
    if (reopened.ok) {
      expect(reopened.warnings.some((w) => w.includes("Shopping cart"))).toBe(true);
      expect(reopened.warnings.some((w) => w.includes("Payment gateway"))).toBe(true);
      // Independently client-confirmed active item survives upstream reopen with persistent conflict flag.
      expect(reopened.value.items.find((i) => i.id === "i_cart")?.lifecycle).toBe("active");
      expect(
        reopened.value.reviewFlags.some(
          (f) => f.status === "open" && f.kind === "conflict" && f.itemId === "i_cart"
        )
      ).toBe(true);
    }

    // P14: manual deactivation blocks automatic reactivation AND emits clear warning.
    const manualProj = makeProject({
      sources: [s1, s2],
      items: [{ ...cart, lifecycle: "inactive", deactivationOrigin: "manual" }],
      decisions: [dEcom],
      dependencies: [{ ...dep, effects: [{ targetType: "item", targetId: "i_cart", action: "activate" }] }],
    });
    const resolvedManual = resolveDecision({ project: manualProj, decisionId: "d_ecom", answer: { optionId: "yes", text: "Yes", evidence: [span(s2, "Yes, add e-commerce")] }, now: NOW, revisionId: "rev_m" });
    expect(resolvedManual.ok).toBe(true);
    if (resolvedManual.ok) {
      expect(resolvedManual.value.items[0]!.lifecycle).toBe("inactive");
      expect(resolvedManual.value.items[0]!.deactivationOrigin).toBe("manual");
      expect(resolvedManual.warnings.some((w) => w.includes("Manual deactivation"))).toBe(true);
      expect(
        resolvedManual.value.reviewFlags.some(
          (f) => f.status === "open" && f.kind === "conflict" && f.itemId === "i_cart"
        )
      ).toBe(true);

      // Governed manual reactivation succeeds.
      const reactivated = reactivateItemManually({ project: resolvedManual.value, itemId: "i_cart", now: NOW, revisionId: "rev_react" });
      expect(reactivated.ok).toBe(true);
      if (reactivated.ok) {
        expect(reactivated.value.items[0]!.lifecycle).toBe("active");
        expect(reactivated.value.items[0]!.deactivationOrigin).toBeUndefined();
      }
    }

    // Superseded items cannot be resurrected via reactivateItemManually.
    const supProj = makeProject({ sources: [s1, s2], items: [{ ...cart, lifecycle: "superseded" }] });
    expect(reactivateItemManually({ project: supProj, itemId: "i_cart", now: NOW, revisionId: "rev_no" }).ok).toBe(false);
  });

  it("keeps multiple complementary confirmed items linked to one open ambiguity decision in agreed scope", () => {
    const base = makeProject();
    const s1 = base.sources[0]!;
    const proj: ProjectState = {
      ...base,
      items: [
        { id: "i_booking", title: "Appointment booking", description: "Patients book slots", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "Appointment booking")], linkedDecisionIds: ["d_rem"] },
        { id: "i_reminders", title: "Automated reminders", description: "Send reminders to patients", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "SMS or WhatsApp reminders")], linkedDecisionIds: ["d_rem"] },
      ],
      decisions: [
        { id: "d_rem", title: "Reminder channel", question: "SMS or WhatsApp?", linkedItemIds: ["i_booking", "i_reminders"], evidence: [span(s1, "SMS or WhatsApp reminders")], origin: "ambiguity", impact: "effort-shaping", status: "open", options: [{ id: "o_sms", label: "SMS" }, { id: "o_wa", label: "WhatsApp" }], answer: null },
      ],
    };
    const compiled = compileArtifacts(proj);
    expect(compiled.ok).toBe(true);
    if (compiled.ok) {
      const ids = compiled.value.checklist.map((c) => c.itemId);
      expect(ids).toContain("i_booking");
      expect(ids).toContain("i_reminders");
    }
  });

  it("warns on out-of-order source timestamps during JSON import without rejecting valid records (P11B)", () => {
    const s1: Source = { id: "s1", kind: "initial", text: "Initial note.", createdAt: T2, sequence: 1 };
    const s2: Source = { id: "s2", kind: "reply", text: "Later seq with earlier clock.", createdAt: T1, sequence: 2 };
    const proj = makeProject({ sources: [s1, s2] });
    const imported = importProjectFromJson(JSON.stringify(proj));
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.warnings.some((w) => w.includes("earlier timestamp"))).toBe(true);
    }
  });
});
