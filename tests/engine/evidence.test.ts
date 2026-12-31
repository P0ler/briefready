import { describe, expect, it } from 'vitest';
import { findQuote, isHedged } from '@/lib/engine/evidence';

describe('quote check', () => {
  it('tolerates spacing and curly quotes and returns original offsets', () => {
    const text = 'Hi. We  need a\n“menu” page, it’s urgent.';
    const span = findQuote(text, 'need a "menu" page, it\'s')!;
    expect(text.slice(span.start, span.end)).toBe('need a\n“menu” page, it’s');
  });
  it('tolerates nothing else', () => {
    expect(findQuote('A Menu page', 'a menu page')).toBeNull();
    expect(findQuote('menu, page', 'menu page')).toBeNull();
    expect(findQuote('menupage', 'menu page')).toBeNull();
    expect(findQuote('abc', '  ')).toBeNull();
  });
  it.each(['might', 'maybe', 'later', 'optional', 'if', 'not sure', 'shayad', 'baad mein'])('sees the hedge "%s"', (word) => {
    expect(isHedged(`Hello. A blog ${word} we want.`, 'A blog')).toBe(true);
  });
  it('looks only at the sentence around the quote', () => {
    expect(isHedged('We want a menu. Maybe a blog.', 'a menu')).toBe(false);
    expect(isHedged('A blog. Maybe A blog.', 'A blog')).toBe(true);
  });
});
