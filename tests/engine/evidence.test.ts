import { describe, expect, it } from "vitest";
import type { Source } from "@/lib/contracts";
import { verifyEvidence } from "@/lib/engine";
import { RESTAURANT_INITIAL_SOURCE } from "../fixtures";

describe("verifyEvidence", () => {
  it("locates exact verbatim UTF-16 spans in the restaurant fixture source", () => {
    const quote = "an online menu with prices and photos";
    const result = verifyEvidence(RESTAURANT_INITIAL_SOURCE, [quote]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toHaveLength(0);
    expect(result.value.unmatchedQuotes).toHaveLength(0);
    expect(result.value.verified).toHaveLength(1);

    const ev = result.value.verified[0]!;
    expect(ev).toEqual({
      sourceId: RESTAURANT_INITIAL_SOURCE.id,
      quote,
      start: 74,
      end: 111,
    });
    expect(RESTAURANT_INITIAL_SOURCE.text.slice(ev.start, ev.end)).toBe(quote);
  });

  it("rejects empty, whitespace-only, fabricated, and unmatched quotations", () => {
    const result = verifyEvidence(RESTAURANT_INITIAL_SOURCE, [
      "",
      "   ",
      "build a native iOS delivery app",
      "AN ONLINE MENU WITH PRICES AND PHOTOS",
    ]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.verified).toHaveLength(0);
    expect(result.value.unmatchedQuotes).toHaveLength(4);
    expect(result.warnings.length).toBeGreaterThanOrEqual(4);
  });

  it("retains repeated quotations with equivalent context and distinguishes them from missing quotes", () => {
    const repeatedSource: Source = {
      id: "src_repeat_equiv",
      kind: "initial",
      text: "We need online booking for dine-in. We also need online booking for private events.",
      createdAt: "2026-12-31T06:00:00.000Z",
    };

    const result = verifyEvidence(repeatedSource, [
      "online booking",
      "totally fabricated quote",
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // Repeated quote is retained (both exact occurrences), missing quote goes to unmatchedQuotes
    expect(result.value.verified).toHaveLength(2);
    expect(result.value.unmatchedQuotes).toEqual(["totally fabricated quote"]);
    for (const ev of result.value.verified) {
      expect(repeatedSource.text.slice(ev.start, ev.end)).toBe("online booking");
    }
    expect(result.warnings.some((w) => /equivalent context/i.test(w))).toBe(true);
    expect(result.warnings.some((w) => /not found verbatim/i.test(w))).toBe(true);
  });

  it("retains repeated quotations with conflicting contexts and flags ambiguity for review", () => {
    const conflictingSource: Source = {
      id: "src_repeat_conflict",
      kind: "initial",
      text: "We need online booking for dine-in. Later we might skip online booking for catering.",
      createdAt: "2026-12-31T06:00:00.000Z",
    };

    const result = verifyEvidence(conflictingSource, ["online booking"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.verified).toHaveLength(2);
    expect(result.value.unmatchedQuotes).toHaveLength(0);
    for (const ev of result.value.verified) {
      expect(conflictingSource.text.slice(ev.start, ev.end)).toBe("online booking");
    }
    expect(
      result.warnings.some((w) => /conflicting contextual signals/i.test(w))
    ).toBe(true);
  });

  it("computes accurate UTF-16 indices around emojis and non-ASCII text", () => {
    const unicodeSource: Source = {
      id: "src_unicode",
      kind: "initial",
      text: "Menu 🍕 with café specials and घर का खाना delivery.",
      createdAt: "2026-12-31T06:00:00.000Z",
    };

    const quote = "café specials";
    const hindiQuote = "घर का खाना";
    const result = verifyEvidence(unicodeSource, [quote, hindiQuote]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.unmatchedQuotes).toHaveLength(0);
    expect(result.value.verified).toHaveLength(2);

    for (const ev of result.value.verified) {
      expect(unicodeSource.text.slice(ev.start, ev.end)).toBe(ev.quote);
    }
    // Surrogate pair '🍕' occupies 2 UTF-16 code units, shifting offsets accordingly.
    expect(result.value.verified[0]!.start).toBe(
      unicodeSource.text.indexOf(quote)
    );
  });

  it("does not mutate source text or quotes array", () => {
    const source: Source = { ...RESTAURANT_INITIAL_SOURCE };
    const quotes = ["a table booking form"];
    const originalText = source.text;
    const result = verifyEvidence(source, quotes);

    expect(result.ok).toBe(true);
    expect(source.text).toBe(originalText);
    expect(quotes).toEqual(["a table booking form"]);
  });
});
