import { describe, expect, it } from 'vitest';
import { getChecklist } from '../lib/checklists';
import { compileBrief } from '../lib/engine/compile';
import { applyChanges, checkChanges } from '../lib/engine/diff';
import { buildProject } from '../lib/engine/state';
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

  it('handles a reply that contradicts the request (switches rules and reopens unsettled questions)', () => {
    const start = freeze(
      buildProject({
        type: 'website',
        source: source('Need a shop. Orders on WhatsApp. Budget is 20k.'),
        proposal: {
          isProjectRequest: true,
          points: [
            { category: 'confirmed', text: 'Orders on WhatsApp', quote: 'Orders on WhatsApp', decisionKey: 'order_method' },
            { category: 'confirmed', text: 'Budget is 20k', quote: 'Budget is 20k', decisionKey: 'budget' },
          ],
          extraDecisions: [],
        },
        checklist: getChecklist('website'),
      }),
    );
    expect(start.questions.find((q) => q.decisionKey === 'cart')!.status).toBe('off');
    expect(start.questions.find((q) => q.decisionKey === 'whatsapp_number')!.status).toBe('open');
    expect(start.questions.some((q) => q.decisionKey === 'budget')).toBe(false);

    const contradiction = freeze(
      source('Actually use an online cart instead of WhatsApp. Also we are not sure about the budget.', 'r2', 'reply'),
    );
    const proposed = checkChanges(start, contradiction, {
      changes: [
        {
          op: 'revise',
          itemId: 's1-p1',
          category: 'confirmed',
          text: 'Orders via Online cart',
          quote: 'use an online cart instead of WhatsApp',
          decisionKey: 'order_method',
          answer: 'Online cart',
        },
        {
          op: 'revise',
          itemId: 's1-p2',
          category: 'unclear',
          text: 'Budget not decided yet',
          quote: 'not sure about the budget',
          decisionKey: 'budget',
        },
      ],
    });

    const updated = applyChanges(start, contradiction, proposed, at);
    expect(updated.questions.find((q) => q.decisionKey === 'cart')!.status).toBe('open');
    expect(updated.questions.find((q) => q.decisionKey === 'checkout')!.status).toBe('open');
    expect(updated.questions.find((q) => q.decisionKey === 'whatsapp_number')!.status).toBe('off');
    expect(updated.questions.find((q) => q.decisionKey === 'budget')!.status).toBe('open');
    expect(updated.items.find((i) => i.id === 's1-p2')!.category).toBe('unclear');
    expect(compileBrief(updated).deliverables).toEqual(['Orders via Online cart']);
  });

  it('holds a hedged contradiction for review instead of confirming the new choice', () => {
    const start = freeze(
      buildProject({
        type: 'website',
        source: source('Need a shop. Orders on WhatsApp.'),
        proposal: {
          isProjectRequest: true,
          points: [{ category: 'confirmed', text: 'Orders on WhatsApp', quote: 'Orders on WhatsApp', decisionKey: 'order_method' }],
          extraDecisions: [],
        },
        checklist: getChecklist('website'),
      }),
    );
    const hedgedReply = freeze(source('Maybe we will switch to an online cart later.', 'r3', 'reply'));
    const proposed = checkChanges(start, hedgedReply, {
      changes: [
        {
          op: 'revise',
          itemId: 's1-p1',
          category: 'confirmed',
          text: 'Orders via Online cart',
          quote: 'switch to an online cart',
          decisionKey: 'order_method',
          answer: 'Online cart',
        },
      ],
    });
    const updated = applyChanges(start, hedgedReply, proposed, at);
    expect(updated.items.find((i) => i.id === 's1-p1')).toMatchObject({ category: 'unclear', needsReview: true });
    expect(updated.questions.find((q) => q.decisionKey === 'order_method')!.status).toBe('open');
    expect(compileBrief(updated).deliverables).toEqual([]);

    // Adding a separate hedged note does not unsettle the already-confirmed WhatsApp choice.
    const hedgedAdd = checkChanges(start, hedgedReply, {
      changes: [
        {
          op: 'add',
          category: 'confirmed',
          text: 'Orders via Online cart',
          quote: 'switch to an online cart',
          decisionKey: 'order_method',
          answer: 'Online cart',
        },
      ],
    });
    const withAdd = applyChanges(start, hedgedReply, hedgedAdd, at);
    expect(withAdd.questions.find((q) => q.decisionKey === 'cart')!.status).toBe('off');
  });
});
