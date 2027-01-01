import { describe, expect, it } from "vitest";
import type { ExtractionDraft, ReplyDraft, Source } from "@/lib/contracts";
import {
  buildProposalFromReply,
  createProjectState,
  recoverEvidenceQuote,
  validateExtraction,
  verifyEvidence,
  verifyEvidenceWithRecovery,
} from "@/lib/engine";

function makeSource(id: string, text: string, sequence = 1): Source {
  return {
    id,
    kind: "initial",
    text,
    createdAt: "2027-01-01T00:00:00.000Z",
    sequence,
  };
}

describe("E17.1 — Safe deterministic evidence recovery", () => {
  it("keeps strict verifyEvidence unchanged for wrapped or ellipsis quotes", () => {
    const src = makeSource("s1", "Budget is INR 60,000. No blog needed.");
    const strict = verifyEvidence(src, ['"Budget is INR 60,000."']);
    expect(strict.ok).toBe(true);
    if (!strict.ok) return;
    expect(strict.value.verified).toHaveLength(0);
    expect(strict.value.unmatchedQuotes).toEqual(['"Budget is INR 60,000."']);
  });

  it("recovers matched ASCII and curly outer quote wrappers with exact UTF-16 spans", () => {
    const src = makeSource(
      "s1",
      "We're an architecture studio wanting a minimalist portfolio website. Budget is INR 60,000."
    );
    const r1 = verifyEvidenceWithRecovery(src, ['"Budget is INR 60,000."']);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.value.verified).toHaveLength(1);
    expect(r1.value.verified[0]!.quote).toBe("Budget is INR 60,000.");
    expect(src.text.slice(r1.value.verified[0]!.start, r1.value.verified[0]!.end)).toBe(
      "Budget is INR 60,000."
    );
    expect(r1.value.recovered).toHaveLength(1);
    expect(r1.value.recovered[0]!.recoveryKind).toBe("outer-quote-wrapper");
    expect(r1.warnings.some((w) => w.includes("Recovered exact evidence"))).toBe(true);

    const r2 = recoverEvidenceQuote(src.text, "\u201CBudget is INR 60,000.\u201D");
    expect(r2?.recoveredQuote).toBe("Budget is INR 60,000.");
    expect(r2?.recoveryKind).toBe("outer-quote-wrapper");
  });

  it("rejects unmatched single-side quote wrappers", () => {
    const src = makeSource("s1", "Budget is INR 60,000.");
    expect(recoverEvidenceQuote(src.text, '"Budget is INR 60,000.')).toBeNull();
    expect(recoverEvidenceQuote(src.text, 'Budget is INR 60,000."')).toBeNull();
  });

  it("recovers outer quotes combined with leading/trailing ASCII or Unicode ellipses (V4-10 pattern)", () => {
    const src = makeSource(
      "s1",
      "We're an architecture studio wanting a minimalist portfolio website with filterable project galleries (Residential, Commercial, Interiors), an About page, and a Press section. Budget is INR 60,000. No blog needed."
    );
    const quotes = [
      '"...filterable project galleries (Residential, Commercial, Interiors)..."',
      '"...an About page..."',
      "\u2026and a Press section.\u2026",
    ];
    const res = verifyEvidenceWithRecovery(src, quotes);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.unmatchedQuotes).toHaveLength(0);
    expect(res.value.verified.map((e) => e.quote)).toEqual([
      "filterable project galleries (Residential, Commercial, Interiors)",
      "an About page",
      "and a Press section.",
    ]);
    expect(res.value.recovered.map((r) => r.recoveryKind)).toEqual([
      "quote-and-edge-ellipsis",
      "quote-and-edge-ellipsis",
      "edge-ellipsis",
    ]);
  });

  it("rejects internal ellipses to avoid concealing material qualifiers, quantities, or restrictions (V4-02 & adversarial probes)", () => {
    const v402 = makeSource(
      "s1",
      "We need print-ready front/back labels plus a consistent box sleeve for our sampler trio."
    );
    const res = verifyEvidenceWithRecovery(v402, [
      "need ... a consistent box sleeve for our sampler trio",
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.verified).toHaveLength(0);
    expect(res.value.unmatchedQuotes).toEqual([
      "need ... a consistent box sleeve for our sampler trio",
    ]);

    expect(
      recoverEvidenceQuote(
        "We need a website only for desktop browsers and a contact form.",
        "need a website ... and a contact form"
      )
    ).toBeNull();
    expect(
      recoverEvidenceQuote(
        "We need 3 logo concepts excluding source files and brand guidelines.",
        "need 3 logo concepts ... and brand guidelines"
      )
    ).toBeNull();
    expect(
      recoverEvidenceQuote(
        "We need print-ready labels for 500 units up to INR 15,000.",
        "need ... up to INR 15,000"
      )
    ).toBeNull();
    expect(
      recoverEvidenceQuote(
        "Support must be available daily except weekends via WhatsApp.",
        "available daily ... via WhatsApp"
      )
    ).toBeNull();
    expect(
      recoverEvidenceQuote(
        "Include revisions capped at 2 rounds for the final deck.",
        "Include revisions ... for the final deck"
      )
    ).toBeNull();
  });

  it("rejects internal ellipses that hide negation, uncertainty, conditional, or retraction signals", () => {
    const negated = "We need a booking form but definitely do not need online checkout right now.";
    expect(recoverEvidenceQuote(negated, "need ... online checkout")).toBeNull();

    const uncertain = "We need a gallery and maybe a press kit later.";
    expect(recoverEvidenceQuote(uncertain, "need ... a press kit")).toBeNull();

    const conditional = "We want 4 reels if you can keep the timeline.";
    expect(recoverEvidenceQuote(conditional, "want ... keep the timeline")).toBeNull();
  });

  it("rejects internal ellipses spanning across sentence boundaries", () => {
    const text = "Build the homepage first. Later we can add a blog.";
    expect(recoverEvidenceQuote(text, "homepage ... add a blog")).toBeNull();
  });

  it("rejects ambiguous repeated matches instead of silently choosing one", () => {
    const text = "Add a blue header and add a blue footer. Also add a green header and add a green footer.";
    expect(recoverEvidenceQuote(text, '"header"')).toBeNull();
    expect(recoverEvidenceQuote(text, "add ... footer")).toBeNull();
  });

  it("rejects Hinglish-to-Devanagari transliteration, Unicode drift, and fabricated quotes (V4-12 pattern)", () => {
    const hinglishSrc = makeSource(
      "s1",
      "Bas agar booking form mein phone number galat ho toh error message dikhana. Trainer profiles mein Instagram link bhi add kar do."
    );
    const devanagari = verifyEvidenceWithRecovery(hinglishSrc, [
      "Bas agar booking form mein phone number galत हो तो error message दिखाना.",
      "Trainer profiles mein Instagram link भी add कर दो.",
    ]);
    expect(devanagari.ok).toBe(true);
    if (!devanagari.ok) return;
    expect(devanagari.value.verified).toHaveLength(0);
    expect(devanagari.value.unmatchedQuotes).toHaveLength(2);

    const unicodeSrc = makeSource("s2", "Provide reliable Wi\u2011Fi onboarding.");
    expect(recoverEvidenceQuote(unicodeSrc.text, '"Wi-Fi onboarding"')).toBeNull();

    const fabricated = verifyEvidenceWithRecovery(unicodeSrc, [
      '"Client requested a mobile app with push notifications"',
    ]);
    expect(fabricated.ok).toBe(true);
    if (!fabricated.ok) return;
    expect(fabricated.value.verified).toHaveLength(0);
  });

  it("recovers formatted evidence in validateExtraction and preserves contextual safeguards", () => {
    const src = makeSource(
      "s1",
      "We need a minimalist website. Budget is INR 60,000. Maybe add a press kit later."
    );
    const draft: ExtractionDraft = {
      projectTitle: "Studio Website",
      items: [
        {
          tempId: "i1",
          title: "Budget is INR 60,000",
          description: "",
          commitment: "confirmed",
          specStatus: "actionable",
          evidenceQuotes: ['"Budget is INR 60,000."'],
          linkedDecisionTempIds: [],
        },
        {
          tempId: "i2",
          title: "Press kit",
          description: "",
          commitment: "tentative",
          specStatus: "under-specified",
          evidenceQuotes: ['"...Maybe add a press kit later."'],
          linkedDecisionTempIds: [],
        },
      ],
      decisions: [],
      dependencies: [],
      recommendations: [],
    };

    const validated = validateExtraction(src, draft);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    expect(validated.value.draft.items).toHaveLength(2);
    expect(validated.value.draft.items[0]!.evidenceQuotes).toEqual(["Budget is INR 60,000."]);
    expect(
      validated.value.reviewFlags.some((f) => f.reason.includes("Recovered exact evidence"))
    ).toBe(true);
    expect(
      validated.value.reviewFlags.some((f) => f.reason.includes("Uncertainty wording"))
    ).toBe(true);

    // Recovered exact quotes pass strict createProjectState verification downstream.
    const stateRes = createProjectState({
      projectId: "p1",
      source: src,
      draft: validated.value.draft,
      now: "2027-01-01T00:00:00.000Z",
    });
    expect(stateRes.ok).toBe(true);
  });

  it("recovers formatted evidence in buildProposalFromReply newItems and reports recovery", () => {
    const initialSource = makeSource("s1", "Need a clean 3-page website.", 1);
    const initial = validateExtraction(initialSource, {
      projectTitle: "Clinic Site",
      items: [
        {
          tempId: "i1",
          title: "Clean 3-page website",
          description: "",
          commitment: "confirmed",
          specStatus: "actionable",
          evidenceQuotes: ["Need a clean 3-page website."],
          linkedDecisionTempIds: [],
        },
      ],
      decisions: [],
      dependencies: [],
      recommendations: [],
    });
    expect(initial.ok).toBe(true);
    if (!initial.ok) return;

    const stateRes = createProjectState({
      projectId: "p1",
      source: initialSource,
      draft: initial.value.draft,
      now: "2027-01-01T00:00:00.000Z",
    });
    expect(stateRes.ok).toBe(true);
    if (!stateRes.ok) return;

    const replySource: Source = {
      id: "s2",
      kind: "reply",
      text: "Please also include a WhatsApp contact button in the footer.",
      createdAt: "2027-01-01T00:05:00.000Z",
      sequence: 2,
    };
    const replyDraft: ReplyDraft = {
      summary: "Added WhatsApp button",
      newItems: [
        {
          tempId: "ni1",
          title: "WhatsApp contact button",
          description: "",
          commitment: "confirmed",
          specStatus: "actionable",
          evidenceQuotes: ['"...a WhatsApp contact button in the footer."'],
          linkedDecisionTempIds: [],
        },
      ],
      itemUpdates: [],
      decisionResolutions: [],
      newDecisions: [],
      newRecommendations: [],
    };

    const propRes = buildProposalFromReply({
      project: stateRes.value,
      source: replySource,
      replyDraft,
      proposalId: "prop1",
    });
    expect(propRes.ok).toBe(true);
    if (!propRes.ok) return;
    expect(propRes.value.changes.some((c) => c.type === "add_item")).toBe(true);
    expect(
      propRes.warnings.some((w) => w.includes("Recovered exact evidence"))
    ).toBe(true);
  });
});
