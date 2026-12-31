import { describe, expect, it } from 'vitest';
import { replyPrompt } from '@/lib/ai/prompts';
import { proposeReply } from '@/lib/ai/propose';
import { tidyReply } from '@/lib/ai/tidy';
import type { ProjectState, ReplyDraft, Source } from '@/lib/contracts';
import { applyProposal, buildProposalFromReply, createProjectState, updateItemManually } from '@/lib/engine';

const NOW = '2026-12-31T00:00:00.000Z';
const source = (id: string, kind: Source['kind'], text: string): Source => ({ id, kind, text, createdAt: NOW });
const empty: ReplyDraft = { summary: 's', newItems: [], itemUpdates: [], decisionResolutions: [], newDecisions: [], newRecommendations: [] };
const value = <T,>(result: { ok: true; value: T } | { ok: false; error: { message: string } }): T => {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

function start(): ProjectState {
  const made = value(createProjectState({
    projectId: 'p', now: NOW, source: source('s0', 'initial', 'I need a website. Budget is INR 20,000.'),
    draft: {
      projectTitle: 'Site', decisions: [], dependencies: [], recommendations: [],
      items: [{ tempId: 'item_1', title: 'Budget is INR 20,000', description: '', commitment: 'confirmed', specStatus: 'actionable', evidenceQuotes: ['Budget is INR 20,000'], linkedDecisionTempIds: [] }],
    },
  }));
  return value(updateItemManually({ project: made, itemId: made.items[0]!.id, patch: { reviewStatus: 'reviewed' }, now: NOW, revisionId: 'r1' }));
}

/** The client hedges a change, so the engine holds it as a question. */
function hedged(): ProjectState {
  const project = start();
  const proposal = value(buildProposalFromReply({
    project, proposalId: 'pr1', source: source('s1', 'reply', 'Maybe increase it to INR 25,000.'),
    replyDraft: { ...empty, itemUpdates: [{ targetItemId: project.items[0]!.id, title: 'Budget is INR 25,000', evidenceQuotes: ['Maybe increase it to INR 25,000'] }] },
  }));
  return value(applyProposal({ project, proposal, now: NOW, revisionId: 'r2' }));
}

describe('pending changes', () => {
  const project = hedged();
  const decision = project.decisions.find((d) => d.pendingChange)!;
  const pending = decision.pendingChange!;

  it('tells the model what is waiting and which option accepts it', () => {
    const { user } = replyPrompt(project, 'Yes, go ahead.');
    expect(user).toContain(`"acceptOptionId":"${pending.acceptOptionId}"`);
    expect(user).toContain(`"targetItemId":"${pending.targetItemId}"`);
  });

  it('keeps a confirmed item confirmed when only its value changes', () => {
    const first = start();
    const update = { targetItemId: first.items[0]!.id, title: 'Budget is INR 25,000', commitment: 'tentative' as const, specStatus: 'under-specified' as const, evidenceQuotes: ['Maybe 25,000'] };
    expect(tidyReply(first, { ...empty, itemUpdates: [update] }).preferred.itemUpdates[0]).toEqual({ targetItemId: update.targetItemId, title: update.title, evidenceQuotes: update.evidenceQuotes });
  });

  it('keeps a real change of intent, even though the title changed', () => {
    const first = start();
    const update = { targetItemId: first.items[0]!.id, title: 'Budget may not be approved', commitment: 'tentative' as const, evidenceQuotes: ['not sure'] };
    expect(tidyReply(first, { ...empty, itemUpdates: [update] }).preferred.itemUpdates[0]).toEqual(update);
  });

  const yes = (quote: string) => ({ targetDecisionId: decision.id, selectedOptionId: pending.acceptOptionId, customAnswerText: null, evidenceQuotes: [quote] });
  const repeat = (title: string, quote: string) => ({ targetItemId: pending.targetItemId, title, evidenceQuotes: [quote] });
  const propose = (text: string, replyDraft: ReplyDraft) =>
    value(proposeReply({ project, proposalId: 'pr2', source: source('s2', 'reply', text), replyDraft }));

  it('applies a definite yes once, even if the model also repeats the change', () => {
    const text = 'Yes, make it INR 25,000.';
    const proposal = propose(text, { ...empty, itemUpdates: [repeat('Budget is INR 25,000', 'make it INR 25,000')], decisionResolutions: [yes('Yes, make it INR 25,000')] });
    expect(proposal.changes.filter((c) => c.type === 'update_item')).toHaveLength(1);
    const next = value(applyProposal({ project, proposal, now: NOW, revisionId: 'r3' }));
    expect(next.decisions.find((d) => d.id === decision.id)!.pendingChange!.status).toBe('applied');
    expect(next.items.filter((i) => i.lifecycle === 'active').map((i) => i.title)).toEqual(['Budget is INR 25,000']);
  });

  it('keeps a new description that arrives with the yes', () => {
    const update = { targetItemId: pending.targetItemId, description: 'Includes hosting for one year', evidenceQuotes: ['that includes hosting for one year'] };
    const proposal = propose('Yes, make it INR 25,000, and that includes hosting for one year.', { ...empty, itemUpdates: [update], decisionResolutions: [yes('Yes, make it INR 25,000')] });
    const next = value(applyProposal({ project, proposal, now: NOW, revisionId: 'r4' }));
    const [item, ...others] = next.items.filter((i) => i.lifecycle === 'active');
    expect(others).toEqual([]);
    expect(item).toMatchObject({ title: 'Budget is INR 25,000', description: 'Includes hosting for one year' });
    // neither change may drop the other's proof
    expect(item!.evidence.map((e) => e.quote)).toEqual(expect.arrayContaining(['Yes, make it INR 25,000', 'that includes hosting for one year']));
    expect(next.decisions.find((d) => d.id === decision.id)!.pendingChange!.status).toBe('applied');
  });

  it("keeps the model's update when the engine does not accept the confirmation", () => {
    const proposal = propose('Make it INR 25,000.', { ...empty, itemUpdates: [repeat('Budget is INR 25,000', 'Make it INR 25,000')], decisionResolutions: [yes('words the client never wrote')] });
    expect(proposal.changes.some((c) => c.type === 'update_item')).toBe(true);
  });

  it('does not treat "yes, but a different amount" as a yes', () => {
    const text = 'Yes, but make it INR 30,000.';
    const tidy = tidyReply(project, { ...empty, itemUpdates: [repeat('Budget is INR 30,000', 'make it INR 30,000')], decisionResolutions: [yes(text)] });
    expect(tidy.preferred.decisionResolutions).toEqual([]);
    expect(tidy.preferred.itemUpdates).toHaveLength(1);
  });
});
