import { describe, expect, it } from 'vitest';
import { ProjectState, type ChangeProposal, type ReplyDraft } from '@/lib/contracts';
import { acceptAll, applyProposal, buildProposal, compileArtifacts, confirmItem, createProjectState, editItem, propagateDependencies, removeItem, resolveDecision, validateProjectState } from '@/lib/engine';
import { NOW, build, draft, freeze, replySource, requirement, restaurant, source } from '../fixtures/restaurant';

const dec = (s: ProjectState, key: string) => s.decisions.find((d) => d.id === `d-${key}`)!;
const byTitle = (s: ProjectState, title: string) => s.items.find((i) => i.title === title)!;
const change = (over: Partial<ReplyDraft['changes'][number]>): ReplyDraft['changes'][number] => ({
  op: 'add', itemId: null, decisionId: null, title: 'T', description: '', commitment: 'confirmed', quote: '', optionLabel: null, ...over,
});
const apply = (s: ProjectState, p: ChangeProposal) => {
  const r = applyProposal(s, p, NOW);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
/** No decision may point at a point that is gone, and the result must still be a valid project. */
const sound = (s: ProjectState) => {
  expect(ProjectState.safeParse(s).error).toBeUndefined();
  const live = new Set(s.items.filter((i) => i.lifecycle !== 'superseded').map((i) => i.id));
  expect(s.decisions.flatMap((d) => d.linkedItemIds).filter((id) => !live.has(id))).toEqual([]);
};

describe('removing and confirming points', () => {
  const state = freeze(restaurant());
  const budget = byTitle(state, 'Budget is INR 20,000');

  it('does nothing to a point already removed', () => {
    const gone = removeItem(state, budget.id, NOW);
    expect(removeItem(gone, budget.id, NOW)).toBe(gone);
    expect(confirmItem(gone, budget.id, NOW)).toBe(gone);
  });
  it('never turns an excluded point into a confirmed one', () => {
    expect(confirmItem(state, byTitle(state, 'No online payments for now').id, NOW)).toBe(state);
  });
  it('drops the question that only asked about the removed point', () => {
    const booking = byTitle(state, 'Table booking');
    const next = removeItem(state, booking.id, NOW);
    expect(compileArtifacts(next).brief).not.toContain('Table booking');
    sound(next);
  });
  it('reopens an answer quoted from the removed point, even with other points linked', () => {
    const s = build('Budget is 100. Budget talk again.', [
      requirement({ title: 'Budget 100', quote: 'Budget is 100', decisionKey: 'budget' }),
      requirement({ title: 'Budget talk', quote: 'Budget talk again', decisionKey: 'budget', commitment: 'tentative' }),
    ]);
    const next = removeItem(s, byTitle(s, 'Budget 100').id, NOW);
    expect(dec(next, 'budget')).toMatchObject({ status: 'open', answer: null });
    expect(next.revisions.at(-1)!.changes.map((c) => c.op)).toContain('update-decision');
    sound(next);
  });
  it('does not pick an option from my wording when confirming', () => {
    const s = build('Maybe some ordering.', [requirement({ title: 'Ordering', quote: 'some ordering', decisionKey: 'order_method' })]);
    const id = byTitle(s, 'Ordering').id;
    const next = confirmItem(editItem(s, id, 'Orders by WhatsApp', NOW), id, NOW);
    expect(dec(next, 'order_method').answer?.optionId).toBeNull();
  });
  it('keeps an open question in the brief when its point is already agreed', () => {
    const next = resolveDecision(acceptAll(state, NOW), 'd-budget', { optionId: null, text: '' }, NOW);
    expect(compileArtifacts(next).brief).toContain('- Budget\n');
  });
});

describe('first analysis', () => {
  it('does not choose the option the client ruled out', () => {
    const s = build('No online cart please, orders are not by online cart.', [
      requirement({ title: 'No online cart for orders', quote: 'No online cart please', commitment: 'excluded', decisionKey: 'order_method', optionLabel: 'Online cart' }),
    ]);
    expect(dec(s, 'order_method').answer?.optionId ?? null).toBeNull();
  });
  it('keeps an answer for a question that is switched on by a later point', () => {
    const s = build('Send to my current number. Orders on WhatsApp.', [
      requirement({ title: 'Current business number', quote: 'my current number', decisionKey: 'whatsapp_number' }),
      requirement({ title: 'Orders on WhatsApp', quote: 'Orders on WhatsApp' }),
    ]);
    expect(dec(s, 'whatsapp_number')).toMatchObject({ status: 'resolved' });
  });
  it('leaves two clashing choices open', () => {
    const s = build('Orders on WhatsApp. Orders by phone call.', [
      requirement({ title: 'Orders on WhatsApp', quote: 'Orders on WhatsApp', decisionKey: 'order_method' }),
      requirement({ title: 'Orders by phone call', quote: 'Orders by phone call', decisionKey: 'order_method' }),
    ]);
    expect(dec(s, 'order_method')).toMatchObject({ status: 'open', answer: null, origin: 'tension' });
  });
  it('stays inside the contract limits with oversized model output', () => {
    const long = 'x'.repeat(600);
    const text = Array.from({ length: 60 }, (_, i) => `n${i}.`).join(' ');
    const s = createProjectState({
      projectId: 'p', source: source(text), now: NOW,
      draft: draft({
        requirements: Array.from({ length: 60 }, (_, i) => requirement({ title: `n${i}`, quote: `n${i}.`, decisionKey: 'budget' })),
        questions: [{ key: long, title: 'Q', question: 'Q?', options: [long, 'A!', 'a'], impact: 'detail', origin: 'missing', quote: null }],
      }),
    });
    sound(s);
    expect(s.decisions.at(-1)!.options.map((o) => o.id)).toHaveLength(2);
  });
});

describe('reopen rules', () => {
  it('stops the rules of a question it reopened', () => {
    const base = restaurant();
    const answered = resolveDecision(resolveDecision(base, 'd-budget', { optionId: null, text: 'x' }, NOW), 'd-pages', { optionId: '1-page', text: '1 page' }, NOW);
    const deps: ProjectState['dependencies'] = [
      { id: 'a', triggerDecisionId: 'd-deadline', condition: { operator: 'equals', optionId: 'later' }, effects: [{ targetType: 'decision', targetId: 'd-pages', action: 'reopen' }] },
      { id: 'b', triggerDecisionId: 'd-pages', condition: { operator: 'equals', optionId: '1-page' }, effects: [{ targetType: 'decision', targetId: 'd-domain', action: 'deactivate' }] },
    ];
    const before = propagateDependencies({ ...answered, dependencies: deps });
    const after = resolveDecision(before, 'd-deadline', { optionId: 'later', text: 'Later' }, NOW);
    expect(dec(after, 'pages').status).toBe('open');
    expect(dec(after, 'domain').status).toBe('open');
  });
});

describe('client replies', () => {
  const state = freeze(acceptAll(restaurant(), NOW));
  const budget = byTitle(state, 'Budget is INR 20,000');
  const two = replySource('Orders on WhatsApp. Orders by phone call too.');
  const both = freeze(buildProposal(state, { changes: [
    change({ title: 'WA', decisionId: 'd-order_method', quote: 'Orders on WhatsApp', optionLabel: 'WhatsApp' }),
    change({ title: 'Phone', decisionId: 'd-order_method', quote: 'Orders by phone call', optionLabel: 'Phone call' }),
  ] }, two));
  const only = (title: string) => ({ ...both, changes: both.changes.filter((c) => c.op !== 'add-item' || c.item.title === title) });

  it('handles two changes on one question, in any approved subset', () => {
    for (const [p, option, n] of [[both, 'phone-call', 2], [only('WA'), 'whatsapp', 1], [only('Phone'), 'phone-call', 1]] as const) {
      const next = apply(state, p);
      expect(dec(next, 'order_method').answer?.optionId).toBe(option);
      expect(dec(next, 'order_method').linkedItemIds.filter((id) => id.startsWith('r1-'))).toHaveLength(n);
      sound(next);
    }
  });
  it('moves every question of a replaced point to the new one', () => {
    const s = { ...state, decisions: state.decisions.map((d) => (d.id === 'd-pages' ? { ...d, linkedItemIds: [budget.id] } : d)) };
    const p = buildProposal(s, { changes: [change({ op: 'revise', itemId: budget.id, decisionId: 'd-budget', quote: 'Now 30' })] }, replySource('Now 30'));
    sound(apply(s, p));
  });
  it('reopens the question when its point is withdrawn', () => {
    const p = buildProposal(state, { changes: [change({ op: 'withdraw', itemId: budget.id, quote: 'Forget the budget' })] }, replySource('Forget the budget'));
    expect(dec(apply(state, p), 'budget')).toMatchObject({ status: 'open', answer: null });
  });
  it('does not unlink an existing point named by an "add"', () => {
    const p = buildProposal(state, { changes: [change({ itemId: budget.id, decisionId: 'd-budget', quote: 'Also 5 more' })] }, replySource('Also 5 more'));
    expect(dec(apply(state, p), 'budget').linkedItemIds).toContain(budget.id);
  });
  it('says so when a change has no point to act on', () => {
    const p = buildProposal(state, { changes: [change({ op: 'revise', itemId: 'nope', quote: 'Hello' })] }, replySource('Hello'));
    expect(p.reviewFlags).toHaveLength(1);
  });
  it('refuses forged proposals', () => {
    const src = replySource('Maybe a blog.');
    const good = buildProposal(state, { changes: [change({ quote: 'a blog' })] }, src);
    const [first] = good.changes;
    if (first?.op !== 'add-item') throw new Error('shape');
    const forge = (item: object) => applyProposal(state, { ...good, changes: [{ op: 'add-item', item: { ...first.item, ...item } }] }, NOW).ok;
    expect(forge({ commitment: 'confirmed' })).toBe(false);
    expect(forge({ evidence: budget.evidence })).toBe(false);
    expect(applyProposal(state, { ...good, source: { ...src, id: 's1' } }, NOW).ok).toBe(false);
    expect(applyProposal(state, { ...good, changes: [first, first] }, NOW).ok).toBe(false);
  });
  it('ignores a question update that carries no new point', () => {
    const d = dec(state, 'pages');
    const src = replySource('1 page');
    const forged: ChangeProposal = { id: 'x', projectId: state.id, baseVersion: state.version, source: src, reviewFlags: [],
      changes: [{ op: 'update-decision', targetId: d.id, before: d, after: { ...d, status: 'resolved', answer: { optionId: '1-page', text: '1 page', evidence: [{ sourceId: 'r1', quote: '1 page', start: 0, end: 6 }] } } }] };
    expect(apply(state, forged)).toBe(state);
  });
  it('refuses to grow past the contract limits', () => {
    const sources = Array.from({ length: 50 }, (_, i) => source('x', `s${i}`));
    const full = { ...state, sources };
    const p = buildProposal(full, { changes: [change({ quote: 'Hi' })] }, replySource('Hi'));
    expect(applyProposal(full, p, NOW).ok).toBe(false);
  });
});

describe('tampered imports', () => {
  const state = acceptAll(restaurant(), NOW);
  const load = (over: Partial<ProjectState>) => {
    const r = validateProjectState({ ...state, ...over });
    if (!r.ok) throw new Error(r.error);
    return r.value;
  };
  const patch = (key: string, p: object) => state.decisions.map((d) => (d.id === `d-${key}` ? { ...d, ...p } : d));

  it('repairs broken questions and links', () => {
    const s = load({
      decisions: patch('pages', { status: 'resolved', answer: null, linkedItemIds: ['ghost'], evidence: [{ sourceId: 's1', quote: 'free', start: 0, end: 4 }] }),
      items: state.items.map((i) => ({ ...i, linkedDecisionIds: ['d-ghost'] })),
    });
    expect(dec(s, 'pages')).toMatchObject({ status: 'open', linkedItemIds: [], evidence: [] });
    expect(s.items.flatMap((i) => i.linkedDecisionIds)).toEqual([]);
    const bad = load({ decisions: patch('pages', { status: 'resolved', answer: { optionId: 'ghost', text: 'x', evidence: [] } }) });
    expect(dec(bad, 'pages').answer?.optionId).toBeNull();
  });
  it('rejects offsets past the end of the text', () => {
    const items = state.items.map((i, n) => (n === 0 ? { ...i, evidence: [{ sourceId: 's1', quote: 'Diwali.', start: state.sources[0]!.text.length - 7, end: 9999 }] } : i));
    expect(load({ items }).items[0]!.evidence).toEqual([]);
  });
  it('stays inside the limits when flags are full', () => {
    const reviewFlags = Array.from({ length: 300 }, (_, i) => ({ id: `f${i}`, itemId: null, reason: 'r', status: 'open' as const }));
    const items = state.items.map((i) => ({ ...i, evidence: [] }));
    sound(load({ reviewFlags, items }));
  });
  it('checks a dense rule graph for cycles quickly', () => {
    const decisions = Array.from({ length: 41 }, (_, i) => ({ ...state.decisions[0]!, id: `n${i}`, linkedItemIds: [] }));
    const dependencies = Array.from({ length: 40 }, (_, i) => ({
      id: `e${i}`, triggerDecisionId: `n${i}`, condition: { operator: 'equals' as const, optionId: 'z' },
      effects: Array.from({ length: Math.min(20, 40 - i) }, (_, j) => ({ targetType: 'decision' as const, targetId: `n${i + j + 1}`, action: 'deactivate' as const })),
    }));
    expect(validateProjectState({ ...state, decisions, dependencies, items: [] }).ok).toBe(true);
  }, 2000);
});
