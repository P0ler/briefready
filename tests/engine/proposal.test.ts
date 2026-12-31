import { describe, expect, it } from 'vitest';
import { ChangeProposal, type ReplyDraft } from '@/lib/contracts';
import { acceptAll, applyProposal, buildProposal, compileArtifacts, validateProposal } from '@/lib/engine';
import { exampleReplyDraft } from '@/features/workspace/example';
import { NOW, freeze, replySource, restaurant } from '../fixtures/restaurant';

const state = freeze(acceptAll(restaurant(), NOW));
const proposal = freeze(buildProposal(state, exampleReplyDraft(state), replySource()));

describe('client reply', () => {
  it('proposes typed changes and alters nothing', () => {
    expect(ChangeProposal.parse(proposal)).toEqual(proposal);
    expect(proposal.changes.map((c) => c.op)).toEqual(['add-item', 'update-decision', 'replace-item', 'update-decision', 'add-item']);
  });
  it('applies in one step, keeps history and updates every output', () => {
    const result = applyProposal(state, proposal, NOW);
    if (!result.ok) throw new Error(result.error);
    const next = result.value;
    expect(next.version).toBe(state.version + 1);
    expect(next.items.find((i) => i.title === 'Budget is INR 20,000')!.lifecycle).toBe('superseded');
    expect(compileArtifacts(next).checklist.map((c) => c.text)).toContain('Budget can stretch to INR 25,000');
    expect(next.decisions.find((d) => d.id === 'd-cart')!.status).toBe('deactivated');
  });
  it('leaves a question alone when its point is not approved', () => {
    const only = { ...proposal, changes: proposal.changes.filter((c) => !(c.op === 'add-item' && c.item.title.includes('WhatsApp'))) };
    const result = applyProposal(state, only, NOW);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.decisions.find((d) => d.id === 'd-order_method')!.status).toBe('open');
  });
  it('rejects stale, foreign and forged proposals', () => {
    const applied = applyProposal(state, proposal, NOW);
    if (!applied.ok) throw new Error(applied.error);
    expect(applyProposal(applied.value, proposal, NOW).ok).toBe(false);
    expect(validateProposal(state, { ...proposal, projectId: 'other' }).ok).toBe(false);
    expect(validateProposal(state, { ...proposal, source: replySource('Something else entirely.') }).ok).toBe(false);
  });
  it('sets aside a change quoting words that are not in the reply', () => {
    const bad: ReplyDraft = { changes: [{ op: 'add', itemId: null, decisionId: null, title: 'App', description: '', commitment: 'confirmed', quote: 'an app', optionLabel: null }] };
    const out = buildProposal(state, bad, replySource());
    expect(out.changes).toEqual([]);
    expect(out.reviewFlags).toHaveLength(1);
  });
});
