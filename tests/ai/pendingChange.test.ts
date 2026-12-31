import { describe, expect, it } from 'vitest';
import { replyPrompt } from '@/lib/ai/prompts';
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
    const draft = tidyReply(first, {
      ...empty,
      itemUpdates: [{ targetItemId: first.items[0]!.id, title: 'Budget is INR 25,000', commitment: 'tentative', specStatus: 'under-specified', evidenceQuotes: ['Maybe 25,000'] }],
    });
    expect(draft.itemUpdates[0]).toEqual({ targetItemId: first.items[0]!.id, title: 'Budget is INR 25,000', evidenceQuotes: ['Maybe 25,000'] });
  });

  it('applies a definite yes once, even if the model also repeats the change', () => {
    const draft = tidyReply(project, {
      ...empty,
      itemUpdates: [{ targetItemId: pending.targetItemId, title: 'Budget is INR 25,000', evidenceQuotes: ['Yes, make it INR 25,000'] }],
      decisionResolutions: [{ targetDecisionId: decision.id, selectedOptionId: pending.acceptOptionId, customAnswerText: null, evidenceQuotes: ['Yes, make it INR 25,000'] }],
    });
    expect(draft.itemUpdates).toEqual([]);
    const proposal = value(buildProposalFromReply({ project, proposalId: 'pr2', source: source('s2', 'reply', 'Yes, make it INR 25,000.'), replyDraft: draft }));
    const next = value(applyProposal({ project, proposal, now: NOW, revisionId: 'r3' }));
    expect(next.decisions.find((d) => d.id === decision.id)!.pendingChange!.status).toBe('applied');
    expect(next.items.filter((i) => i.lifecycle === 'active').map((i) => i.title)).toEqual(['Budget is INR 25,000']);
  });
});
