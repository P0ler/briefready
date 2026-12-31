import { describe, expect, it } from 'vitest';
import { applyChanges, checkChanges } from '../lib/engine/diff';
import { reverify } from '../lib/engine/verify';
import { build, freeze, source } from './helpers';

const project = freeze(
  build('We need a blog. Also five pages.', [{ category: 'confirmed', text: 'Blog', quote: 'a blog' }]),
);
const reply = freeze(source('Drop the blog. We will pay 20k. Maybe a shop.', 'r1', 'reply'));
const at = '2026-12-31T10:00:00Z';

describe('checkChanges', () => {
  it('drops unquoted changes and missing targets', () => {
    const out = checkChanges(project, reply, {
      changes: [
        { op: 'add', text: 'App', category: 'confirmed', quote: 'an app' },
        { op: 'remove', itemId: 'nope', quote: 'Drop the blog' },
        { op: 'revise', quote: 'Drop the blog' },
      ],
    });
    expect(out).toEqual([]);
  });
});

describe('applyChanges', () => {
  const changes = freeze(
    checkChanges(project, reply, {
      changes: [
        { op: 'remove', itemId: 's1-p1', quote: 'Drop the blog' },
        { op: 'revise', itemId: 'm-budget', category: 'confirmed', text: '20k budget', quote: 'pay 20k' },
        { op: 'add', category: 'confirmed', text: 'Shop', quote: 'a shop' },
      ],
    }),
  );
  const next = applyChanges(project, reply, changes, at);

  it('moves a removed item to excluded and keeps history', () => {
    expect(next.items.find((i) => i.id === 's1-p1')).toMatchObject({ category: 'excluded', evidence: [{ sourceId: 'r1' }] });
    expect(next.history[0]).toMatchObject({ op: 'remove', before: { category: 'confirmed' }, approvedAt: at });
  });
  it('settles the question and the missing item', () => {
    expect(next.items.find((i) => i.id === 'm-budget')).toMatchObject({ category: 'confirmed', text: '20k budget' });
    expect(next.questions.find((q) => q.decisionKey === 'budget')!.status).toBe('answered');
  });
  it('replaces the gap when a new point fills it', () => {
    const added = checkChanges(project, reply, {
      changes: [{ op: 'add', category: 'confirmed', text: '20k', quote: 'pay 20k', decisionKey: 'budget' }],
    });
    const out = applyChanges(project, reply, added, at);
    expect(out.items.some((i) => i.id === 'm-budget')).toBe(false);
    expect(out.questions.find((q) => q.decisionKey === 'budget')!.status).toBe('answered');
  });
  it('holds hedged reply points for review', () => {
    expect(next.items.find((i) => i.text === 'Shop')).toMatchObject({ category: 'unclear', proposed: 'confirmed', needsReview: true });
  });
  it('applies only what was approved, once', () => {
    expect(applyChanges(project, reply, [], at)).toBe(project);
    expect(applyChanges(next, reply, changes, at)).toBe(next);
    expect(reverify(next)).toEqual(next);
  });
});
