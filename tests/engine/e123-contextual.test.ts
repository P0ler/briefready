import { describe, expect, it } from "vitest";
import type { Decision, Evidence, ProjectState, Source } from "@/lib/contracts";
import {
  buildBuilderAuthorizationBinding,
  compileArtifacts,
  resolveDecision,
} from "@/lib/engine";
import { checkPendingChangeAuthorization } from "@/lib/engine/shared";

const T1 = "2027-01-01T09:00:00.000Z";
const T2 = "2027-01-01T09:10:00.000Z";
const T3 = "2027-01-01T09:20:00.000Z";
const NOW = "2027-01-01T10:00:00.000Z";

function span(source: Source, quote: string): Evidence {
  const start = source.text.indexOf(quote);
  if (start === -1) throw new Error(`Quote not found: "${quote}"`);
  return { sourceId: source.id, quote, start, end: start + quote.length };
}

function baseProject(overrides: Partial<ProjectState> = {}): ProjectState {
  const s1: Source = { id: "s1", kind: "initial", text: "Base.", createdAt: T1, sequence: 1 };
  return {
    schemaVersion: 1,
    id: "proj_e123",
    title: "E12.3 Contextual Reliability",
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

describe("E12.3 — Contextual and Multilingual Reliability (P1, P6, P7, P8, P12)", () => {
  it("P1: isolates deferred/build-excluded items while preserving behavioral negation and exclusions", () => {
    const s1: Source = {
      id: "s1",
      kind: "initial",
      text: "Do not build an online payment gateway—phase 2 only. Do not allow two patients to book the same slot. App must work without an internet connection. Do not include a blog.",
      createdAt: T1,
      sequence: 1,
    };
    const proj = baseProject({
      sources: [s1],
      items: [
        { id: "i_pay", title: "Online payment gateway", description: "", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "Do not build an online payment gateway—phase 2 only.")], linkedDecisionIds: [] },
        { id: "i_nodouble", title: "Prevent double-booking", description: "", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "Do not allow two patients to book the same slot.")], linkedDecisionIds: [] },
        { id: "i_offline", title: "Offline mode", description: "", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "App must work without an internet connection.")], linkedDecisionIds: [] },
        { id: "i_noblog", title: "No blog", description: "", provenance: "client-quoted", commitment: "excluded", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "Do not include a blog.")], linkedDecisionIds: [] },
      ],
    });
    const compiled = compileArtifacts(proj);
    expect(compiled.ok).toBe(true);
    if (compiled.ok) {
      const checklistIds = compiled.value.checklist.map((c) => c.itemId);
      expect(checklistIds).not.toContain("i_pay");
      expect(checklistIds).toContain("i_nodouble");
      expect(checklistIds).toContain("i_offline");
      expect(compiled.value.exclusions.map((e) => e.itemId)).toContain("i_noblog");
    }
  });

  it("P6: allows concordant English/Hinglish withdrawal confirmations while blocking anti-withdrawal", () => {
    const s1: Source = { id: "s1", kind: "initial", text: "We want a blog.", createdAt: T1, sequence: 1 };
    const s2: Source = { id: "s2", kind: "reply", text: "Maybe drop the blog.", createdAt: T2, sequence: 2 };
    const makeW = (): Decision => ({
      id: "d_w",
      title: "Remove blog?",
      question: "Remove blog?",
      linkedItemIds: ["i_blog"],
      evidence: [span(s2, "Maybe drop the blog.")],
      origin: "ambiguity",
      impact: "quote-blocking",
      status: "open",
      options: [{ id: "opt_yes", label: "Yes, remove" }, { id: "opt_no", label: "No, keep" }],
      answer: null,
      pendingChange: {
        id: "pc_w",
        targetItemId: "i_blog",
        acceptOptionId: "opt_yes",
        operation: { kind: "supersede", previousLifecycle: "active" },
        proposalEvidence: [span(s2, "Maybe drop the blog.")],
        status: "pending",
      },
    });

    const check = (text: string) => {
      const s3: Source = { id: "s3", kind: "reply", text, createdAt: T3, sequence: 3 };
      const dec = makeW();
      return checkPendingChangeAuthorization({
        pendingChange: dec.pendingChange!,
        decisionId: dec.id,
        answerText: text,
        evidence: [span(s3, text)],
        sourceMap: new Map([[s1.id, s1], [s2.id, s2], [s3.id, s3]]),
        projectSources: [s1, s2, s3],
      });
    };

    expect(check("Yes, skip the blog—we don't need it anymore.").authorized).toBe(true);
    expect(check("Haan, blog nahi chahiye, hata do.").authorized).toBe(true);
    expect(check("Actually no, keep the blog—we still need it.").authorized).toBe(false);

    // End-to-end withdrawal requires explicit builder-verified binding.
    const s3: Source = { id: "s3", kind: "reply", text: "Haan, blog nahi chahiye, hata do.", createdAt: T3, sequence: 3 };
    const proj = baseProject({
      sources: [s1, s2, s3],
      items: [{ id: "i_blog", title: "Blog", description: "", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "We want a blog.")], linkedDecisionIds: ["d_w"] }],
      decisions: [makeW()],
    });
    const binding = buildBuilderAuthorizationBinding({ project: proj, decisionId: "d_w", evidence: [span(s3, s3.text)], verifiedAt: NOW });
    expect(binding.ok).toBe(true);
    if (binding.ok) {
      const applied = resolveDecision({ project: proj, decisionId: "d_w", answer: { optionId: "opt_yes", text: s3.text, evidence: [span(s3, s3.text)], authorizationBinding: binding.value }, now: NOW, revisionId: "rev_w" });
      expect(applied.ok).toBe(true);
      if (applied.ok) {
        expect(applied.value.items[0]!.lifecycle).toBe("superseded");
      }
    }
  });

  it("P7: holds materially qualified approvals", () => {
    const s1: Source = { id: "s1", kind: "initial", text: "Website.", createdAt: T1, sequence: 1 };
    const s2: Source = { id: "s2", kind: "reply", text: "Maybe build iOS and Android apps.", createdAt: T2, sequence: 2 };
    const pc: NonNullable<Decision["pendingChange"]> = {
      id: "pc_app",
      targetItemId: "i_app",
      acceptOptionId: "opt_yes",
      operation: { kind: "revise", previous: { title: "Website" }, next: { title: "iOS and Android apps" } },
      proposalEvidence: [span(s2, "Maybe build iOS and Android apps.")],
      status: "pending",
    };
    for (const phrase of [
      "Approved, Android only though.",
      "Yes, go ahead as long as it stays within ₹25,000.",
    ]) {
      const s3: Source = { id: "s3", kind: "reply", text: phrase, createdAt: T3, sequence: 3 };
      const res = checkPendingChangeAuthorization({
        pendingChange: pc,
        answerText: phrase,
        evidence: [span(s3, phrase)],
        sourceMap: new Map([[s1.id, s1], [s2.id, s2], [s3.id, s3]]),
        projectSources: [s1, s2, s3],
      });
      expect(res.authorized, phrase).toBe(false);
    }
  });

  it("P8A: isolates clearly separate contrastive clauses without contaminating confirmed launch scope", () => {
    const s1: Source = {
      id: "s1",
      kind: "initial",
      text: "Definitely Razorpay UPI at launch, though maybe PayPal later.",
      createdAt: T1,
      sequence: 1,
    };
    const proj = baseProject({
      sources: [s1],
      items: [
        { id: "i_upi", title: "Razorpay UPI checkout", description: "", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "Definitely Razorpay UPI at launch")], linkedDecisionIds: [] },
        { id: "i_paypal", title: "PayPal", description: "", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(s1, "maybe PayPal later")], linkedDecisionIds: [] },
      ],
    });
    const compiled = compileArtifacts(proj);
    expect(compiled.ok).toBe(true);
    if (compiled.ok) {
      const ids = compiled.value.checklist.map((c) => c.itemId);
      expect(ids).toContain("i_upi");
      expect(ids).not.toContain("i_paypal");
    }
  });

  it("P12: handles WhatsApp Hinglish variants, idiomatic approvals (without hiding rejections), and Hinglish UX conditions", () => {
    const s1: Source = { id: "s1", kind: "initial", text: "Checkout.", createdAt: T1, sequence: 1 };
    const s2: Source = { id: "s2", kind: "reply", text: "Maybe add checkout.", createdAt: T2, sequence: 2 };
    const pc: NonNullable<Decision["pendingChange"]> = {
      id: "pc_ctx",
      targetItemId: "i_c",
      acceptOptionId: "opt_yes",
      operation: { kind: "revise", previous: { title: "Basic" }, next: { title: "Full checkout" } },
      proposalEvidence: [span(s2, "Maybe add checkout.")],
      status: "pending",
    };
    const auth = (text: string) => {
      const s3: Source = { id: "s3", kind: "reply", text, createdAt: T3, sequence: 3 };
      return checkPendingChangeAuthorization({
        pendingChange: pc,
        answerText: text,
        evidence: [span(s3, text)],
        sourceMap: new Map([[s1.id, s1], [s2.id, s2], [s3.id, s3]]),
        projectSources: [s1, s2, s3],
      }).authorized;
    };

    // P12A: WhatsApp Hinglish rejections/deferrals blocked
    expect(auth("nhi abhi cancel karo")).toBe(false);
    expect(auth("bad me dekhenge")).toBe(false);
    expect(auth("rehne do")).toBe(false);
    expect(auth("hata do")).toBe(false);

    // P12B: Idiomatic approvals pass, but do NOT hide actual rejection/retraction
    expect(auth("No problem, go ahead!")).toBe(true);
    expect(auth("Koi dikkat nahi, final kar do.")).toBe(true);
    expect(auth("No problem, actually don't add that.")).toBe(false);

    // P12C: Hinglish behavioral UX condition compiles as confirmed
    const sUx: Source = { id: "s_ux", kind: "initial", text: "Agar payment fail ho toh error message dikhana.", createdAt: T1, sequence: 1 };
    const uxProj = baseProject({
      sources: [sUx],
      revisions: [{ id: "rev_ux", sourceId: "s_ux", createdAt: T1, summary: "Init", changes: [] }],
      items: [
        { id: "i_ux", title: "Show payment error", description: "", provenance: "client-quoted", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", reviewStatus: "reviewed", evidence: [span(sUx, "Agar payment fail ho toh error message dikhana.")], linkedDecisionIds: [] },
      ],
    });
    const compiled = compileArtifacts(uxProj);
    expect(compiled.ok && compiled.value.checklist.some((c) => c.itemId === "i_ux")).toBe(true);
  });
});
