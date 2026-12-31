'use client';
import { useState } from 'react';
import type { ChangeProposal, Evidence, Item, ProjectState, StateChange } from '@/lib/contracts';
import { MAX_INPUT } from '@/lib/limits';
import { Tag, type Category } from '@/components/ui';
import { exampleReplyText } from './example';
import type { Workspace } from './useWorkspace';

type Row = { changes: StateChange[]; label: string; category?: Category; before?: string; title: string; evidence?: Evidence[] };
const categoryFor = ({ commitment }: Item): Category => (commitment === 'tentative' ? 'unclear' : commitment);

/** One row per change. A new point and the point it replaces share a row. */
function rowsOf(project: ProjectState, all: StateChange[]): Row[] {
  const item = (id: string) => project.items.find((i) => i.id === id);
  const added = new Set(all.flatMap((c) => (c.type === 'add_item' ? [c.item.id] : [])));
  return all.flatMap((c): Row[] => {
    switch (c.type) {
      case 'add_item': {
        const old = all.filter((x) => x.type === 'supersede_item' && x.supersededByItemId === c.item.id);
        const before = old.map((x) => (x.type === 'supersede_item' && item(x.itemId)?.title) || '').join(', ');
        const label = !old.length ? 'Added' : c.item.commitment === 'excluded' ? 'Withdrawn' : 'Revised';
        return [{ changes: [c, ...old], label, category: categoryFor(c.item), before: before === c.item.title ? '' : before, title: c.item.title, evidence: c.item.evidence }];
      }
      case 'supersede_item':
        return c.supersededByItemId && added.has(c.supersededByItemId) ? [] : [{ changes: [c], label: 'Removed', title: item(c.itemId)?.title ?? 'A point' }];
      case 'update_item': {
        const old = item(c.itemId);
        const title = c.next.title ?? old?.title ?? 'A point';
        const excluded = c.next.commitment === 'excluded';
        return [{ changes: [c], label: excluded ? 'Withdrawn' : 'Revised', category: excluded ? 'excluded' : undefined, before: old && old.title !== title ? old.title : '', title, evidence: c.next.evidence?.slice(-1) }];
      }
      case 'add_decision':
        return [{ changes: [c], label: c.decision.pendingChange ? 'Ask the client to confirm' : 'New question', category: c.decision.pendingChange ? 'unclear' : undefined, title: c.decision.question, evidence: c.decision.evidence }];
      case 'resolve_decision':
        return [{ changes: [c], label: 'Answered', title: `${project.decisions.find((d) => d.id === c.decisionId)?.question ?? 'Question'} ${c.nextAnswer.text}`, evidence: c.nextAnswer.evidence }];
      case 'add_recommendation':
        return [{ changes: [c], label: 'Idea', category: 'suggested', title: c.recommendation.title }];
      default:
        return [{ changes: [c], label: 'Updated', title: c.type.replaceAll('_', ' ') }];
    }
  });
}

export function ReplyPanel({ workspace }: { workspace: Workspace }) {
  const { proposal, busy, isExample } = workspace;
  const [reply, setReply] = useState(isExample ? exampleReplyText : '');
  const [applied, setApplied] = useState(false);
  // The saved reply can only be applied once.
  const used = isExample && !!workspace.project?.sources.some((s) => s.kind === 'reply');
  const apply = (p: ChangeProposal) => { if (workspace.apply(p)) { setApplied(true); if (!isExample) setReply(''); } };
  if (proposal && workspace.project) return <Review key={proposal.id} project={workspace.project} proposal={proposal} onApply={apply} onDiscard={workspace.discard} />;
  const done = (applied || used) && (
    <p role="status" className="font-semibold">Changes applied. <button type="button" className="quiet underline" onClick={() => workspace.go('brief')}>See the brief</button></p>
  );
  if (used) return <div className="panel p-5">{done}</div>;
  return (
    <form className="panel space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); if (reply.trim()) workspace.readReply(reply); }}>
      {done}
      <h2 className="text-base">Client replied?</h2>
      <p className="soft">Paste it here. Nothing changes until you approve it.</p>
      <label className="sr-only" htmlFor="reply">Client reply</label>
      <textarea id="reply" rows={6} maxLength={MAX_INPUT} value={reply} readOnly={isExample} onChange={(e) => setReply(e.target.value)} className="field w-full p-3 text-base" />
      {isExample && <p className="soft text-sm">Saved example reply. No AI is used for it.</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-go" disabled={busy || !reply.trim()}>{busy ? 'Reading the reply…' : 'Find the changes'}</button>
        {busy && <button type="button" className="btn btn-line" onClick={workspace.cancel}>Cancel</button>}
      </div>
    </form>
  );
}

function Review({ project, proposal, onApply, onDiscard }: { project: ProjectState; proposal: ChangeProposal; onApply: (p: ChangeProposal) => void; onDiscard: () => void }) {
  const [skip, setSkip] = useState<number[]>([]);
  const rows = rowsOf(project, proposal.changes);
  const approved = rows.filter((_, i) => !skip.includes(i));
  const setAside = proposal.reviewFlags.filter((f) => f.itemId === null);
  const apply = () => {
    const ticked = new Set(approved.flatMap((r) => r.changes));
    const changes = proposal.changes.filter((c) => ticked.has(c));
    // Nothing may point at a new point that was left unticked.
    const ids = new Set([...project.items.map((i) => i.id), ...changes.flatMap((c) => (c.type === 'add_item' ? [c.item.id] : []))]);
    onApply({
      ...proposal,
      changes: changes.map((c) => (c.type === 'add_decision' ? { ...c, decision: { ...c.decision, linkedItemIds: c.decision.linkedItemIds.filter((id) => ids.has(id)) } } : c)),
      reviewFlags: proposal.reviewFlags.filter((f) => f.itemId === null || ids.has(f.itemId)),
    });
  };
  return (
    <div className="panel space-y-3 p-5">
      <h2 className="text-base">{rows.length ? 'Check each change' : 'No change found with proof'}</h2>
      <ul className="space-y-2.5">
        {rows.map((r, i) => (
          <li key={i} className="paper p-4">
            <label className="flex min-h-11 cursor-pointer gap-3">
              <input type="checkbox" className="mt-1 size-5 shrink-0 accent-[#18181b]" checked={!skip.includes(i)} onChange={() => setSkip((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]))} />
              <span className="min-w-0">
                <span className="mb-1.5 flex flex-wrap items-center gap-2"><strong>{r.label}</strong>{r.category && <Tag category={r.category} />}</span>
                {r.before && <span className="soft block line-through">{r.before}</span>}
                <span className="block font-semibold">{r.title}</span>
                {r.evidence?.[0] && <span className="recess num soft mt-2 block !rounded-md px-3 py-2">Quote: “{r.evidence[0].quote}”</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {setAside.length > 0 && <ul className="soft space-y-1 text-[13px]">{setAside.map((f) => <li key={f.id}>{f.reason}</li>)}</ul>}
      <div className="flex flex-wrap gap-2">
        {approved.length > 0 && <button type="button" className="btn btn-go" onClick={apply}>Apply {approved.length} {approved.length === 1 ? 'change' : 'changes'}</button>}
        <button type="button" className="btn btn-line" onClick={onDiscard}>Discard</button>
      </div>
    </div>
  );
}
