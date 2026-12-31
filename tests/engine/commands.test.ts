import { describe, expect, it } from 'vitest';
import type { ProjectState } from '@/lib/contracts';
import { compileArtifacts, confirmItem, removeItem, reopenDecision, resolveDecision, updateItemManually, updateRecommendationStatus, validateProjectState } from '@/lib/engine';
import { NOW, build, item, sample, unwrap } from '../fixtures/builders';

const project = sample();
const run = { project, now: NOW, revisionId: 'v2' };
const dec = (s: ProjectState, id: string) => s.decisions.find((d) => d.id === id);
const point = (s: ProjectState, id: string) => s.items.find((i) => i.id === id)!;
const code = (r: ReturnType<typeof confirmItem>) => (r.ok ? 'ok' : r.error.code);

describe('manual changes', () => {
  it('confirms a hedged point on purpose, and the result survives a reload', () => {
    const next = unwrap(confirmItem({ ...run, itemId: 'blog' }));
    expect(point(next, 'blog')).toMatchObject({ commitment: 'confirmed', reviewStatus: 'reviewed' });
    expect(dec(next, 'confirm_blog')!.status).toBe('resolved');
    expect(next.reviewFlags.every((f) => f.status === 'resolved')).toBe(true);
    expect([next.version, next.revisions.length, next.revisions.at(-1)!.id]).toEqual([2, 2, 'v2']);
    expect(unwrap(validateProjectState(next))).toEqual(next);
  });
  it('refuses to confirm what is not tentative or has no quote', () => {
    expect(code(confirmItem({ ...run, itemId: 'menu' }))).toBe('INVALID_TRANSITION');
    expect(code(confirmItem({ ...run, itemId: 'ghost' }))).toBe('NOT_FOUND');
    const bare = { ...project, items: project.items.map((i) => ({ ...i, evidence: [] })) };
    expect(code(confirmItem({ ...run, project: bare, itemId: 'blog' }))).toBe('EVIDENCE_NOT_FOUND');
  });
  it('labels edited wording, and reviews', () => {
    const next = unwrap(updateItemManually({ ...run, itemId: 'menu', patch: { title: 'Menu', reviewStatus: 'reviewed' } }));
    expect(point(next, 'menu').provenance).toBe('builder-edited');
    expect(unwrap(compileArtifacts(next)).checklist).toEqual([{ itemId: 'menu', text: 'Menu (my wording)' }]);
    expect(unwrap(updateItemManually({ ...run, itemId: 'menu', patch: { title: 'a menu page' } }))).toBe(project);
  });
  it('does not let my wording choose an option for the client', () => {
    const s = build('Maybe some ordering.', { items: [item('o', 'some ordering', { linkedDecisionTempIds: ['website.order_method'] })] });
    const edited = unwrap(updateItemManually({ project: s, itemId: 'o', patch: { title: 'Orders by WhatsApp' }, now: NOW, revisionId: 'a' }));
    expect(dec(unwrap(confirmItem({ project: edited, itemId: 'o', now: NOW, revisionId: 'b' })), 'website.order_method')!.answer?.optionId).toBeNull();
  });
  it('removing a point reopens what rested on it and drops its own question', () => {
    const next = unwrap(removeItem({ ...run, itemId: 'budget' }));
    expect(point(next, 'budget').lifecycle).toBe('superseded');
    expect(dec(next, 'website.budget')).toMatchObject({ status: 'open', answer: null, linkedItemIds: [] });
    expect(next.revisions.at(-1)!.changes.map((c) => c.type)).toEqual(['supersede_item', 'reopen_decision']);
    expect(dec(unwrap(removeItem({ ...run, itemId: 'blog' })), 'confirm_blog')).toBeUndefined();
    expect(code(removeItem({ ...run, project: next, itemId: 'budget', revisionId: 'v3' }))).toBe('INVALID_TRANSITION');
  });
  it('making a point tentative again reopens its answer', () => {
    expect(dec(unwrap(updateItemManually({ ...run, itemId: 'budget', patch: { commitment: 'tentative' } })), 'website.budget')!.status).toBe('open');
  });
});

describe('answers and suggestions', () => {
  const answer = { optionId: 'whatsapp', text: 'WhatsApp', evidence: [] };
  it('keeps my answer as a note, runs the rules, and can be undone', () => {
    const next = unwrap(resolveDecision({ ...run, decisionId: 'website.order_method', answer }));
    expect(dec(next, 'website.cart')!.status).toBe('deactivated');
    expect(unwrap(compileArtifacts(next)).brief).toContain('My notes (not confirmed by the client)\n- Ordering method: WhatsApp');
    const back = unwrap(reopenDecision({ project: next, decisionId: 'website.order_method', now: NOW, revisionId: 'v3' }));
    expect(back.decisions).toEqual(project.decisions);
  });
  it('refuses bad answers', () => {
    const go = (decisionId: string, over: object) => code(resolveDecision({ ...run, decisionId, answer: { ...answer, ...over } }));
    expect(go('website.order_method', { optionId: 'nope' })).toBe('INVALID_REFERENCE');
    expect(go('website.order_method', { text: ' ' })).toBe('INVALID_SCHEMA');
    expect(go('website.whatsapp_number', { optionId: null })).toBe('INVALID_TRANSITION');
    expect(go('website.order_method', { evidence: [{ sourceId: 's1', quote: 'WhatsApp', start: 0, end: 8 }] })).toBe('EVIDENCE_NOT_FOUND');
  });
  it('keeps suggestions apart from what the client agreed', () => {
    const next = unwrap(updateRecommendationStatus({ ...run, recommendationId: 'rec_1', status: 'accepted' }));
    expect(unwrap(compileArtifacts(next)).brief).toContain('My additions (not confirmed by the client)\n- Alt text');
    expect(unwrap(compileArtifacts(next)).checklist).toEqual([]);
  });
});
