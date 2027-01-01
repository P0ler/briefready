import { describe, expect, it } from 'vitest';
import { exactQuote, exactQuotes } from '@/lib/ai/quotes';

const source = "Make a menu page, but only in Hindi, with photos. We don’t want online payment.\nMenu chahiye shayad baad mein.";

describe('exactQuote', () => {
  it('removes quotation marks and dots the model added', () => {
    expect(exactQuote(source, '"Make a menu page"')).toBe('Make a menu page');
    expect(exactQuote(source, "'with photos'")).toBe('with photos');
    expect(exactQuote(source, '…"only in Hindi"...')).toBe('only in Hindi');
  });

  it("returns the client's own apostrophe and line break", () => {
    expect(exactQuote(source, "We don't want online payment")).toBe('We don’t want online payment');
    expect(exactQuote(source, 'online payment. Menu chahiye')).toBe('online payment.\nMenu chahiye');
  });

  it('puts skipped words back instead of joining around them', () => {
    expect(exactQuote(source, 'Make a menu page ... with photos')).toBe('Make a menu page, but only in Hindi, with photos');
  });

  it('leaves a quote it cannot trace for EvidenceLock to reject', () => {
    for (const quote of ['Make a blog page', 'मेन्यू चाहिए', 'Make a menu page ... online payment', 'with photos ... menu page'])
      expect(exactQuote(source, quote)).toBe(quote);
  });

  it('cleans only the evidence lists of an answer', () => {
    const draft = { summary: '"x"', itemUpdates: [{ title: '"Menu"', evidenceQuotes: ['"with photos"'] }] };
    expect(exactQuotes(draft, source)).toEqual({ summary: '"x"', itemUpdates: [{ title: '"Menu"', evidenceQuotes: ['with photos'] }] });
  });
});
