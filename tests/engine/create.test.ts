import { describe, expect, it } from 'vitest';
import { ProjectStateSchema, type ProjectState } from '@/lib/contracts';
import { compileArtifacts, createProjectState, detectGaps, propagateDependencies, resolveDecision, validateProjectState } from '@/lib/engine';
import { NOW, build, item, question, sample, unwrap } from '../fixtures/builders';
import { RESTAURANT_EXTRACTION_DRAFT, RESTAURANT_INITIAL_SOURCE, RESTAURANT_PROJECT_STATE } from '../fixtures';

const dec = (s: ProjectState, id: string) => s.decisions.find((d) => d.id === id)!;
const point = (s: ProjectState, id: string) => s.items.find((i) => i.id === id)!;

describe('createProjectState', () => {
  it('works on the team fixture', () => {
    const s = unwrap(createProjectState({ projectId: 'p', source: RESTAURANT_INITIAL_SOURCE, draft: RESTAURANT_EXTRACTION_DRAFT, now: NOW }));
    expect(ProjectStateSchema.parse(s)).toEqual(s);
    expect(s.items).toEqual(RESTAURANT_PROJECT_STATE.items.map((i) => ({ ...i, reviewStatus: 'pending' })));
    expect(dec(s, 'dec_ordering_method')).toEqual(RESTAURANT_PROJECT_STATE.decisions[0]);
    expect(dec(s, 'website.budget')).toMatchObject({ status: 'open', origin: 'missing' });
    expect(unwrap(validateProjectState(s))).toEqual(s);
    const online = unwrap(resolveDecision({ project: s, decisionId: 'dec_ordering_method', answer: { optionId: 'opt_online_pay', text: 'Online', evidence: [] }, now: NOW, revisionId: 'x' }));
    expect(point(online, 'item_ordering_gateway')).toMatchObject({ lifecycle: 'active', specStatus: 'actionable' });
  });
  it('sets aside claims without a quote and holds hedged ones', () => {
    const s = build('Maybe a blog.', { items: [item('app', '', { title: 'App' }), item('shop', 'a shop'), item('blog', 'a blog')] });
    expect(s.items.map((i) => [i.id, i.commitment, i.reviewStatus])).toEqual([['blog', 'tentative', 'pending']]);
    expect(s.reviewFlags.slice(0, 2)).toMatchObject([{ itemId: null, reason: 'Set aside, no matching quote: App' }, { itemId: null, reason: 'Set aside, no matching quote: a shop' }]);
    expect(s.reviewFlags[2]).toMatchObject({ itemId: 'blog', status: 'open' });
    expect(dec(s, 'confirm_blog')).toMatchObject({ question: 'Can you confirm: a blog?', status: 'open', linkedItemIds: ['blog'] });
  });
  it('infers the project type from the IDs, then from the words', () => {
    const types = (s: ProjectState) => [...new Set(s.decisions.map((d) => d.id.split('.')[0]))];
    expect(types(build('Something for my website', { decisions: [question('video.length')] }))).toEqual(['video']);
    expect(types(build('I need a logo', {}))).toEqual(['design']);
    expect(types(build('Hello', {}))).toEqual(['website']);
  });
  it('answers a checklist question and runs its rules', () => {
    const s = build('Orders on WhatsApp.', { items: [item('wa', 'Orders on WhatsApp', { linkedDecisionTempIds: ['website.order_method'] })] });
    expect(dec(s, 'website.order_method')).toMatchObject({ status: 'resolved', answer: { optionId: 'whatsapp' } });
    expect([dec(s, 'website.cart').status, dec(s, 'website.whatsapp_number').status]).toEqual(['deactivated', 'open']);
  });
  it('leaves two clashing choices open', () => {
    const link = { linkedDecisionTempIds: ['website.order_method'] };
    const s = build('Orders on WhatsApp. Orders by phone call.', { items: [item('a', 'Orders on WhatsApp', link), item('b', 'Orders by phone call', link)] });
    expect(dec(s, 'website.order_method')).toMatchObject({ status: 'open', answer: null, origin: 'tension' });
  });
  it('does not choose the option the client ruled out', () => {
    const s = build('No online cart please.', { items: [item('a', 'No online cart please', { commitment: 'excluded', linkedDecisionTempIds: ['website.order_method'] })] });
    expect(dec(s, 'website.order_method').answer).toMatchObject({ optionId: null, text: 'Not included: No online cart please' });
  });
  it('drops invalid and looping rules', () => {
    const options = [{ tempId: 'y', label: 'Y' }];
    const rule = (from: string, to: string, option = 'y') => ({ triggerDecisionTempId: from, condition: { operator: 'equals' as const, optionTempId: option }, effects: [{ targetType: 'decision' as const, targetTempId: to, action: 'deactivate' as const }] });
    const s = build('x', { decisions: [question('a', { options }), question('b', { options })], dependencies: [rule('a', 'b'), rule('b', 'a'), rule('a', 'ghost'), rule('a', 'b', 'nope')] });
    expect(s.dependencies.filter((d) => ['a', 'b'].includes(d.triggerDecisionId))).toHaveLength(1);
  });
  it('makes repeated IDs unique', () => {
    const s = build('one two', { items: [item('a', 'one'), item('a', 'two')], decisions: [question('a', { linkedItemTempIds: ['a'] })] });
    expect(s.items.map((i) => i.id)).toEqual(['a', 'a_2']);
    expect(dec(s, 'a_3').linkedItemIds).toEqual(['a']);
  });
});

describe('rules and outputs', () => {
  it('needs an answer before "not-equals" holds, and refuses loops', () => {
    const s = sample();
    const rule = (from: string, to: string) => ({ id: from, triggerDecisionId: from, condition: { operator: 'not-equals' as const, optionId: 'whatsapp' }, effects: [{ targetType: 'decision' as const, targetId: to, action: 'deactivate' as const }] });
    const one = { ...s, dependencies: [rule('website.order_method', 'website.pages')] };
    expect(dec(unwrap(propagateDependencies(one)), 'website.pages').status).toBe('open');
    expect(propagateDependencies({ ...one, dependencies: [rule('website.pages', 'website.pages')] })).toMatchObject({ ok: false, error: { code: 'DEPENDENCY_CYCLE' } });
  });
  it('counts nothing as agreed before review, and asks quote blockers first', () => {
    const out = unwrap(compileArtifacts(sample()));
    expect(out.checklist).toEqual([]);
    expect(out.questions[0]!.impact).toBe('quote-blocking');
    expect(detectGaps(sample())).toContainEqual(expect.objectContaining({ kind: 'unresolved-decision', recordId: 'confirm_blog' }));
  });
});

describe('tampered imports', () => {
  const s = sample();
  it('quarantines hedged points marked confirmed and repairs broken answers', () => {
    const items = s.items.map((i) => ({ ...i, commitment: 'confirmed' as const, linkedDecisionIds: [...i.linkedDecisionIds, 'ghost'] }));
    const decisions = s.decisions.map((d) => (d.id === 'website.pages' ? { ...d, status: 'resolved' as const, linkedItemIds: ['ghost'] } : d));
    const out = unwrap(validateProjectState({ ...s, items, decisions }));
    expect(point(out, 'blog')).toMatchObject({ commitment: 'tentative', reviewStatus: 'pending', linkedDecisionIds: ['confirm_blog'] });
    expect(dec(out, 'website.pages')).toMatchObject({ status: 'open', linkedItemIds: [] });
  });
});
