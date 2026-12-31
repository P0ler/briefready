import { describe, expect, it } from 'vitest';
import type { ChangeProposal, ProjectState, ReplyDraft } from '@/lib/contracts';
import { applyProposal, buildProposalFromReply, compileArtifacts, validateProjectState } from '@/lib/engine';
import { RESTAURANT_CHANGE_PROPOSAL, RESTAURANT_PROJECT_STATE } from '../fixtures';
import { NOW, freeze, item, question, reply, replySource, sample, unwrap } from '../fixtures/builders';

const project = sample();
const propose = (text: string, over: Partial<ReplyDraft>, on = project) =>
  freeze(unwrap(buildProposalFromReply({ project: on, source: replySource(text), replyDraft: reply(over), proposalId: 'prop' })));
const run = (proposal: ChangeProposal, on = project) => applyProposal({ project: on, proposal, now: NOW, revisionId: 'v2' });
const code = (proposal: ChangeProposal, on = project) => {
  const r = run(proposal, on);
  return r.ok ? 'ok' : r.error.code;
};
const dec = (s: ProjectState, id: string) => s.decisions.find((d) => d.id === id)!;
const types = (p: ChangeProposal) => p.changes.map((c) => c.type);

const budget25 = { targetItemId: 'budget', title: 'Budget is INR 25,000', evidenceQuotes: ['Budget is now 25,000'] };
const full = propose('Budget is now 25,000. Orders on WhatsApp. Yes to a gallery.', {
  itemUpdates: [budget25],
  newItems: [item('wa', 'Orders on WhatsApp', { linkedDecisionTempIds: ['website.order_method'] }), item('gallery', 'a gallery', { linkedDecisionTempIds: ['g'] })],
  newDecisions: [question('g')],
  newRecommendations: [{ title: 'Backups', description: 'Keep a copy', category: 'best-practice' }],
});

describe('reading a reply', () => {
  it('proposes typed changes', () => {
    expect(types(full)).toEqual(['add_item', 'add_item', 'add_item', 'supersede_item', 'resolve_decision', 'resolve_decision', 'add_decision', 'add_recommendation']);
  });
  it('sets aside unquoted claims and keeps hedged ones tentative', () => {
    const p = propose('Maybe WhatsApp orders.', {
      newItems: [item('app', 'an app'), item('wa', 'WhatsApp orders')],
      decisionResolutions: [{ targetDecisionId: 'website.order_method', selectedOptionId: 'whatsapp', customAnswerText: null, evidenceQuotes: ['WhatsApp orders'] }],
    });
    expect(types(p)).toEqual(['add_item', 'add_decision']);
    expect(p.reviewFlags).toHaveLength(3);
    expect(p.changes[0]).toMatchObject({ item: { commitment: 'tentative' } });
  });
  it('leaves two different answers open', () => {
    const link = { linkedDecisionTempIds: ['website.order_method'] };
    expect(types(propose('Orders on WhatsApp. Orders by phone call.', { newItems: [item('a', 'Orders on WhatsApp', link), item('b', 'Orders by phone call', link)] }))).toEqual(['add_item', 'add_item']);
  });
});

describe('applying a reply', () => {
  it('applies the team fixture', () => {
    const next = unwrap(run(RESTAURANT_CHANGE_PROPOSAL, RESTAURANT_PROJECT_STATE));
    expect(dec(next, 'dec_ordering_method').answer?.optionId).toBe('opt_whatsapp');
    expect(next.items.find((i) => i.id === 'item_ordering_gateway')!.lifecycle).toBe('inactive');
    expect(unwrap(compileArtifacts(next)).checklist.map((c) => c.itemId)).toEqual(['item_instagram_gallery']);
    expect(unwrap(compileArtifacts(next)).brief).toContain('WhatsApp ordering selected');
  });
  it('replaces points, moves links, runs the rules and survives a reload', () => {
    const next = unwrap(run(full));
    expect(next.items.find((i) => i.id === 'budget')!.lifecycle).toBe('superseded');
    expect(dec(next, 'website.budget')).toMatchObject({ status: 'resolved', linkedItemIds: ['budget_2'], answer: { text: 'Budget is INR 25,000' } });
    expect(dec(next, 'website.cart').status).toBe('deactivated');
    expect(dec(next, 'g').linkedItemIds).toEqual(['gallery']);
    expect(next.items.filter((i) => i.evidence[0]!.sourceId === 'r1').every((i) => i.reviewStatus === 'reviewed')).toBe(true);
    expect([next.version, next.sources.length]).toEqual([2, 2]);
    expect(unwrap(validateProjectState(next))).toEqual(next);
  });
  it('keeps a point when its replacement was unticked', () => {
    const next = unwrap(run({ ...full, changes: full.changes.filter((c) => !(c.type === 'add_item' && c.item.id === 'budget_2') && c.type !== 'resolve_decision') }));
    expect(next.items.find((i) => i.id === 'budget')!.lifecycle).toBe('active');
    expect(dec(next, 'website.budget').answer?.text).toBe('Budget is INR 20,000');
    const none = unwrap(run({ ...full, changes: full.changes.filter((c) => c.type === 'supersede_item') }));
    expect(none).toBe(project);
  });
  it('reopens the question when a point is dropped or becomes unsure', () => {
    for (const p of [
      propose('Forget the budget.', { itemUpdates: [{ targetItemId: 'budget', supersede: true, evidenceQuotes: ['Forget the budget'] }] }),
      propose('Maybe 30,000.', { itemUpdates: [{ targetItemId: 'budget', title: '30,000', evidenceQuotes: ['30,000'] }] }),
    ]) {
      const next = unwrap(run(p));
      expect(dec(next, 'website.budget')).toMatchObject({ status: 'open', answer: null });
      expect(next.revisions.at(-1)!.changes.at(-1)!.type).toBe('reopen_decision');
    }
  });
  it('rejects stale, foreign and forged proposals', () => {
    expect(code(full, unwrap(run(full)))).toBe('STALE_VERSION');
    expect(code({ ...full, projectId: 'x' })).toBe('PROJECT_MISMATCH');
    expect(code({ ...full, source: replySource('Something else') })).toBe('EVIDENCE_NOT_FOUND');
    expect(code({ ...full, source: project.sources[0]! })).toBe('DUPLICATE_ID');
    expect(code({ ...full, changes: [full.changes[0]!, full.changes[0]!] })).toBe('DUPLICATE_ID');
    expect(code({ ...full, changes: [{ type: 'update_item', itemId: 'blog', previous: {}, next: { commitment: 'confirmed' } }] })).toBe('INVALID_TRANSITION');
    const hedge = propose('Maybe a shop.', { newItems: [item('shop', 'a shop')] });
    const [first] = hedge.changes;
    if (first?.type !== 'add_item') throw new Error('shape');
    expect(code({ ...hedge, changes: [{ ...first, item: { ...first.item, commitment: 'confirmed' } }] })).toBe('INVALID_TRANSITION');
    expect(code({ ...hedge, changes: [{ ...first, item: { ...first.item, evidence: [] } }] })).toBe('EVIDENCE_NOT_FOUND');
  });
});
