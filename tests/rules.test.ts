import { describe, expect, it } from 'vitest';
import { answerQuestion } from '../lib/engine/rules';
import { rejectItem } from '../lib/engine/state';
import type { Checklist, Project } from '../lib/schema';
import { build, checklist, freeze } from './helpers';

const answer = (p: Project, key: string, value: string, list: Checklist = checklist) =>
  answerQuestion(freeze(p), `q-${key}`, value, list);
const status = (p: Project, key: string) => p.questions.find((q) => q.decisionKey === key)?.status;
const has = (p: Project, id: string) => p.items.some((i) => i.id === id);

describe('answerQuestion', () => {
  const start = answer(build('We need a site.', []), 'budget', '20k');

  it('turns questions off, on and back open, confirming nothing', () => {
    const next = answer(start, 'ordering', 'whatsapp');
    expect(['ordering', 'cart', 'number', 'budget'].map((k) => status(next, k))).toEqual(['answered', 'off', 'open', 'open']);
    expect([has(next, 'm-cart'), has(next, 'm-number')]).toEqual([false, true]);
    expect(next.items.every((i) => i.category === 'missing')).toBe(true);
  });

  it('undoes everything when the answer changes', () => {
    for (const value of ['Cart', '']) {
      const next = answer(answer(start, 'ordering', 'WhatsApp'), 'ordering', value);
      expect(['cart', 'number', 'budget'].map((k) => status(next, k))).toEqual(['open', 'off', 'answered']);
      expect([has(next, 'm-cart'), has(next, 'm-number')]).toEqual([true, false]);
    }
  });

  it('undoes chains', () => {
    const chained: Checklist = { ...checklist, rules: [...checklist.rules, { when: { key: 'number', answer: 'none' }, off: ['pages'] }] };
    let p = answer(start, 'ordering', 'WhatsApp', chained);
    p = answer(p, 'number', 'none', chained);
    expect(status(p, 'pages')).toBe('off');
    p = answer(p, 'ordering', 'Cart', chained);
    expect(status(p, 'pages')).toBe('open');
  });

  it('ignores off and unknown questions', () => {
    expect(answer(start, 'number', '1')).toBe(start);
    expect(answer(start, 'nope', '1')).toBe(start);
  });

  it('does not bring back a rejected gap on an unrelated answer', () => {
    const next = answer(rejectItem(start, 'm-pages'), 'ordering', 'WhatsApp');
    expect(has(next, 'm-pages')).toBe(false);
  });
});
