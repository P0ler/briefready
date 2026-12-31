import { describe, expect, it } from 'vitest';
import { compileBrief, toText } from '../lib/engine/compile';
import { answerQuestion } from '../lib/engine/rules';
import { editItem } from '../lib/engine/state';
import { build, checklist, freeze } from './helpers';

const start = build('We need a menu page. No app. Maybe a blog.', [
  { category: 'confirmed', text: 'Menu page', quote: 'menu page' },
  { category: 'excluded', text: 'Mobile app', quote: 'No app' },
  { category: 'confirmed', text: 'Blog', quote: 'a blog' },
  { category: 'suggested', text: 'SEO' },
]);
const project = freeze(answerQuestion(editItem(start, 's1-p1', 'Menu with prices'), 'q-budget', '20k', checklist));

describe('compile', () => {
  const out = compileBrief(project);

  it('shows only confirmed points as agreed, marking edits', () => {
    expect(out.brief[0]).toEqual({ heading: 'Agreed', lines: ['Menu with prices (my wording)'] });
    expect(out.deliverables).toEqual(['Menu with prices (my wording)']);
    expect(out.exclusions).toEqual(['Mobile app']);
  });
  it('lists the rest as to be confirmed, with notes labelled', () => {
    const lines = out.brief[1]!.lines;
    expect(lines).toContain('Blog');
    expect(lines).toContain('Budget (my note, not confirmed: 20k)');
    expect(out.questions[0]).toBe('How do people order?');
    expect(out.questions).toContain('Can you confirm: Blog?');
  });
  it('is deterministic', () => {
    expect(toText(project)).toBe(toText(structuredClone(project)));
    expect(toText(project)).toContain('To be confirmed');
  });
});
