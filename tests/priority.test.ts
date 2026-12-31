import { describe, expect, it } from 'vitest';
import { blockers, orderQuestions } from '../lib/engine/priority';
import { build, freeze } from './helpers';

describe('priority', () => {
  const p = freeze(build('We need a site.', []));

  it('orders blocker, effort, detail and is stable', () => {
    expect(orderQuestions(p.questions).map((q) => q.decisionKey)).toEqual(['ordering', 'budget', 'pages', 'cart', 'number']);
  });
  it('names open blockers', () => {
    expect(blockers(p).map((q) => q.decisionKey)).toEqual(['ordering', 'budget']);
  });
});
