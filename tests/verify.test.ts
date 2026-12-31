import { describe, expect, it } from 'vitest';
import { findQuote, reverify } from '../lib/engine/verify';
import { acceptItem } from '../lib/engine/state';
import { build, freeze } from './helpers';

describe('findQuote', () => {
  it('tolerates spacing and curly quotes and returns original offsets', () => {
    const text = 'Hi. We  need a\n\u201Cmenu\u201D page, it\u2019s urgent.';
    const span = findQuote(text, 'need a "menu" page, it\'s')!;
    expect(text.slice(span.start, span.end)).toBe('need a\n\u201Cmenu\u201D page, it\u2019s');
  });
  it('tolerates CRLF, tabs, and Hinglish text with curly apostrophes', () => {
    const text = 'Bhai\twebsite\r\nchahiye,\t\u2018WhatsApp\u2019 pe\u2019s orders.';
    const span = findQuote(text, "website chahiye, 'WhatsApp' pe's")!;
    expect(text.slice(span.start, span.end)).toBe('website\r\nchahiye,\t\u2018WhatsApp\u2019 pe\u2019s');
  });
  it('tolerates nothing else (punctuation, case, or word-split differences fail)', () => {
    expect(findQuote('A Menu page', 'a menu page')).toBeNull();
    expect(findQuote('menu, page', 'menu page')).toBeNull();
    expect(findQuote('menu page.', 'menu page!')).toBeNull();
    expect(findQuote('menu, page', 'menu , page')).toBeNull();
    expect(findQuote('menupage', 'menu page')).toBeNull();
    expect(findQuote('abc', '  ')).toBeNull();
  });
});

describe('Hinglish and hedge detection', () => {
  it('keeps verified Hinglish quotes as confirmed and holds Hinglish hedges for review', () => {
    const p = build('Bhai bakery site chahiye. Shayad blog add karein. Table booking baad mein.', [
      { category: 'confirmed', text: 'Website for bakery', quote: 'bakery site chahiye' },
      { category: 'confirmed', text: 'Add a blog', quote: 'blog add karein' },
      { category: 'confirmed', text: 'Table booking', quote: 'Table booking' },
    ]);
    expect(p.items.find((i) => i.id === 's1-p1')).toMatchObject({ category: 'confirmed' });
    expect(p.items.find((i) => i.id === 's1-p2')).toMatchObject({ category: 'unclear', needsReview: true, flags: ['hedged'] });
    expect(p.items.find((i) => i.id === 's1-p3')).toMatchObject({ category: 'unclear', needsReview: true, flags: ['hedged'] });
  });
});

describe('reverify', () => {
  const base = build('We need a menu page.', [{ category: 'confirmed', text: 'Menu', quote: 'menu page' }]);

  it('leaves a valid project alone', () => {
    expect(reverify(freeze(base))).toEqual(base);
  });
  it('demotes forged evidence', () => {
    const forged = structuredClone(base);
    forged.items[0]!.evidence[0]!.quote = 'free hosting';
    const item = reverify(forged).items[0]!;
    expect(item).toMatchObject({ category: 'unclear', evidence: [], needsReview: true });
    expect(item.flags).toContain('quote-not-found');
  });
  it('repairs offsets', () => {
    const moved = structuredClone(base);
    moved.items[0]!.evidence[0]!.start = 0;
    expect(reverify(moved).items[0]!.evidence).toEqual(base.items[0]!.evidence);
  });
  it('holds a hedged item imported as confirmed, but keeps an accepted one', () => {
    const hedged = build('Maybe a blog.', [{ category: 'confirmed', text: 'Blog', quote: 'a blog' }]);
    const accepted = acceptItem(hedged, 's1-p1');
    expect(reverify(accepted).items[0]!.category).toBe('confirmed');
    const forged = structuredClone(accepted);
    forged.items[0]!.flags = [];
    expect(reverify(forged).items[0]!.category).toBe('unclear');
  });
  it('strips evidence from suggested items', () => {
    const forged = structuredClone(base);
    forged.items[0]!.category = 'suggested';
    expect(reverify(forged).items[0]!.evidence).toEqual([]);
  });
});
