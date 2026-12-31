import { describe, expect, it } from 'vitest';
import { parseProject } from '../lib/storage';
import { build } from './helpers';

describe('parseProject (imported project files)', () => {
  const valid = build('We need a menu page.', [
    { category: 'confirmed', text: 'Menu', quote: 'menu page', decisionKey: 'pages' },
  ]);

  it('accepts a valid exported project', () => {
    expect(parseProject(JSON.stringify(valid))).toEqual(valid);
  });

  it.each([
    ['broken JSON', '{not json'],
    ['empty string', ''],
    ['null', 'null'],
    ['array', '[]'],
    ['wrong version', JSON.stringify({ ...valid, version: 2 })],
    ['unknown type', JSON.stringify({ ...valid, type: 'mobile' })],
    ['missing history', JSON.stringify({ version: 1, type: 'website', sources: valid.sources, items: [], questions: [] })],
    ['empty sources', JSON.stringify({ ...valid, sources: [] })],
    ['blank source text', JSON.stringify({ ...valid, sources: [{ ...valid.sources[0]!, text: '   ' }] })],
    ['reply without request source', JSON.stringify({ ...valid, sources: [{ ...valid.sources[0]!, kind: 'reply' }] })],
    ['duplicate item IDs', JSON.stringify({ ...valid, items: [valid.items[0]!, valid.items[0]!] })],
    ['negative evidence span', JSON.stringify({
      ...valid,
      items: [{ ...valid.items[0]!, evidence: [{ sourceId: 's1', quote: 'menu', start: -1, end: 4 }] }],
    })],
    ['inverted evidence span', JSON.stringify({
      ...valid,
      items: [{ ...valid.items[0]!, evidence: [{ sourceId: 's1', quote: 'menu', start: 10, end: 5 }] }],
    })],
  ])('rejects malformed project (%s)', (_name, raw) => {
    expect(parseProject(raw)).toBeNull();
  });

  it('re-verifies forged evidence, freelancer-confirmed claims, and unbacked answered questions on import', () => {
    const tampered = structuredClone(valid);
    tampered.items[0]!.evidence[0]!.quote = 'free lifetime support';
    tampered.questions.push({
      id: 'q-pages',
      decisionKey: 'pages',
      text: 'Which pages?',
      options: [],
      impact: 'effort',
      status: 'answered',
      aiFound: false,
    });
    tampered.items.push({
      id: 'f1',
      category: 'confirmed',
      text: 'Freelancer note',
      evidence: [{ sourceId: 's1', quote: 'menu page', start: 10, end: 19 }],
      origin: 'freelancer',
      editedByUser: true,
      needsReview: false,
      flags: [],
    });
    tampered.history.push({
      id: 'h1',
      op: 'add',
      itemId: 's1-p1',
      after: tampered.items[0]!,
      evidence: { sourceId: 's1', quote: 'not in source', start: 0, end: 5 },
      approvedAt: '2026-12-31T10:00:00Z',
    });

    const parsed = parseProject(JSON.stringify(tampered))!;
    expect(parsed).not.toBeNull();
    expect(parsed.items[0]).toMatchObject({ category: 'unclear', evidence: [], needsReview: true });
    expect(parsed.items[0]!.flags).toContain('quote-not-found');
    expect(parsed.questions.find((q) => q.decisionKey === 'pages')!.status).toBe('open');
    expect(parsed.items.find((i) => i.id === 'f1')).toMatchObject({ category: 'unclear', evidence: [] });
    expect(parsed.history).toEqual([]);
  });
});
