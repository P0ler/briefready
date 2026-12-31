import { describe, expect, it } from 'vitest';
import { ProjectState } from '@/lib/contracts';
import { acceptAll, acceptItem, compileArtifacts, confirmItem, createProjectState, editItem, propagateDependencies, removeItem, resolveDecision, setRecommendation, validateProjectState } from '@/lib/engine';
import { NOW, build, draft, freeze, requirement, restaurant, source } from '../fixtures/restaurant';

const status = (s: ProjectState, key: string) => s.decisions.find((d) => d.id === `d-${key}`)?.status;

describe('createProjectState', () => {
  const state = freeze(restaurant());

  it('matches the shared contract and keeps every point pending', () => {
    expect(ProjectState.parse(state)).toEqual(state);
    expect(state.items.every((i) => i.reviewStatus === 'pending' && i.provenance === 'client-quoted')).toBe(true);
    for (const item of state.items) for (const e of item.evidence) expect(state.sources[0]!.text.slice(e.start, e.end)).toBe(e.quote);
  });
  it('sets aside claims with no matching quote', () => {
    const s = build('We need a menu page.', [requirement({ title: 'Shop', quote: 'online shop' }), requirement({ title: 'App' })]);
    expect(s.items).toEqual([]);
    expect(s.reviewFlags.map((f) => f.reason)).toEqual(['Set aside, no matching quote: Shop', 'Set aside, no matching quote: App']);
  });
  it('holds hedged wording as tentative with an open flag', () => {
    const booking = state.items.find((i) => i.title === 'Table booking')!;
    expect(booking.commitment).toBe('tentative');
    expect(state.reviewFlags).toContainEqual(expect.objectContaining({ itemId: booking.id, status: 'open' }));
  });
  it('asks about every gap, and about tentative points', () => {
    expect(status(state, 'purpose')).toBe('open');
    expect(status(state, 'budget')).toBe('resolved');
    expect(status(state, 'whatsapp_number')).toBe('deactivated');
    expect(state.decisions.some((d) => d.question === 'Can you confirm: Table booking?')).toBe(true);
  });
  it('runs the rules on the first analysis', () => {
    const s = build('Orders will come on WhatsApp.', [requirement({ title: 'Orders on WhatsApp', quote: 'Orders will come on WhatsApp' })]);
    expect([status(s, 'cart'), status(s, 'checkout'), status(s, 'whatsapp_number')]).toEqual(['deactivated', 'deactivated', 'open']);
  });
  it('does not repeat an answered checklist question the model found again', () => {
    const s = createProjectState({
      projectId: 'p', source: source('I want trendy music.'), now: NOW,
      draft: draft({ projectType: 'video', recommendations: [], requirements: [requirement({ title: 'Trendy music', quote: 'want trendy music', decisionKey: 'music' })],
        questions: [{ key: 'music_style', title: 'Music', question: 'What music?', options: [], impact: 'detail', origin: 'missing', quote: null }] }),
    });
    expect(s.decisions.filter((d) => d.id.startsWith('d-music'))).toHaveLength(1);
  });
});

describe('commands', () => {
  const state = freeze(restaurant());
  const booking = state.items.find((i) => i.title === 'Table booking')!;

  it('counts nothing as agreed until reviewed, and flagged points are not bulk accepted', () => {
    expect(compileArtifacts(state).checklist).toEqual([]);
    const next = acceptAll(state, NOW);
    expect(compileArtifacts(next).checklist.map((c) => c.text)).toContain('Budget is INR 20,000');
    expect(next.items.find((i) => i.id === booking.id)!.reviewStatus).toBe('pending');
  });
  it('confirms a hedged point only on purpose, and records a revision', () => {
    const next = confirmItem(state, booking.id, NOW);
    expect(next.items.find((i) => i.id === booking.id)).toMatchObject({ commitment: 'confirmed', reviewStatus: 'reviewed' });
    expect(next.version).toBe(1);
    expect(next.revisions).toHaveLength(1);
    expect(validateProjectState(next)).toEqual({ ok: true, value: next });
  });
  it('labels edited wording and keeps removed points as superseded', () => {
    const first = state.items[0]!;
    expect(compileArtifacts(acceptItem(editItem(state, first.id, 'Cafe site', NOW), first.id, NOW)).checklist[0]!.text).toBe('Cafe site (my wording)');
    expect(removeItem(state, first.id, NOW).items.find((i) => i.id === first.id)!.lifecycle).toBe('superseded');
  });
  it('switches questions off and on again from an answer, keeping it as my note', () => {
    const whatsapp = resolveDecision(state, 'd-order_method', { optionId: 'whatsapp', text: 'WhatsApp' }, NOW);
    expect([status(whatsapp, 'cart'), status(whatsapp, 'whatsapp_number')]).toEqual(['deactivated', 'open']);
    expect(compileArtifacts(whatsapp).brief).toContain('My notes (not confirmed by the client)');
    const cart = resolveDecision(whatsapp, 'd-order_method', { optionId: 'online-cart', text: 'Online cart' }, NOW);
    expect([status(cart, 'cart'), status(cart, 'whatsapp_number')]).toEqual(['open', 'deactivated']);
  });
  it('refuses unknown options and switched-off questions', () => {
    expect(resolveDecision(state, 'd-order_method', { optionId: 'nope', text: 'x' }, NOW)).toBe(state);
    expect(resolveDecision(state, 'd-whatsapp_number', { optionId: null, text: 'x' }, NOW)).toBe(state);
  });
  it('keeps suggestions apart until added, and never calls them agreed', () => {
    const next = setRecommendation(state, state.recommendations[0]!.id, 'accepted', NOW);
    expect(compileArtifacts(next).brief).toContain('My additions (not confirmed by the client)');
    expect(compileArtifacts(next).checklist).toEqual([]);
  });
  it('lists quote blockers first', () => {
    expect(compileArtifacts(state).questions[0]!.impact).toBe('quote-blocking');
  });
  it('does not let an open question satisfy "not-equals"', () => {
    const s = propagateDependencies({ ...state, dependencies: [{ id: 'x', triggerDecisionId: 'd-order_method', condition: { operator: 'not-equals', optionId: 'whatsapp' }, effects: [{ targetType: 'decision', targetId: 'd-pages', action: 'deactivate' }] }] });
    expect(status(s, 'pages')).toBe('open');
  });
});
