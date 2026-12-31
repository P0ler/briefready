'use client';
import { useState } from 'react';
import { MAX_INPUT, type ChangeProposal, type StateChange } from '@/lib/contracts';
import { Tag, type Category } from '@/components/ui';
import { exampleReplyText } from './example';
import type { Workspace } from './useWorkspace';

type ItemChange = Extract<StateChange, { op: 'add-item' | 'replace-item' }>;
const itemOf = (c: ItemChange) => (c.op === 'add-item' ? c.item : c.after);
const categoryFor = (c: ItemChange): Category => {
  const { commitment } = itemOf(c);
  return commitment === 'tentative' ? 'unclear' : commitment;
};

export function ReplyPanel({ workspace }: { workspace: Workspace }) {
  const { proposal, busy, isExample } = workspace;
  const [reply, setReply] = useState(isExample ? exampleReplyText : '');
  const [applied, setApplied] = useState(false);
  // The saved reply can only be applied once.
  const used = isExample && !!workspace.project?.sources.some((s) => s.kind === 'reply');
  const apply = (p: ChangeProposal) => { if (workspace.apply(p)) { setApplied(true); if (!isExample) setReply(''); } };
  if (proposal) return <Review key={proposal.id} proposal={proposal} onApply={apply} onDiscard={workspace.discard} />;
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

function Review({ proposal, onApply, onDiscard }: { proposal: ChangeProposal; onApply: (p: ChangeProposal) => void; onDiscard: () => void }) {
  const [skip, setSkip] = useState<string[]>([]);
  const changes = proposal.changes.filter((c): c is ItemChange => c.op === 'add-item' || c.op === 'replace-item');
  const approved = changes.filter((c) => !skip.includes(itemOf(c).id));
  const setAside = proposal.reviewFlags.filter((f) => f.itemId === null);
  // Question updates go along; the engine ignores any whose point was not approved.
  const apply = () => onApply({ ...proposal, changes: proposal.changes.filter((c) => c.op === 'update-decision' || approved.includes(c as ItemChange)) });
  return (
    <div className="panel space-y-3 p-5">
      <h2 className="text-base">{changes.length ? 'Check each change' : 'No change found with proof'}</h2>
      <ul className="space-y-2.5">
        {changes.map((c) => {
          const item = itemOf(c);
          return (
            <li key={item.id} className="paper p-4">
              <label className="flex min-h-11 cursor-pointer gap-3">
                <input type="checkbox" className="mt-1 size-5 shrink-0 accent-[#18181b]" checked={!skip.includes(item.id)} onChange={() => setSkip((s) => (s.includes(item.id) ? s.filter((x) => x !== item.id) : [...s, item.id]))} />
                <span className="min-w-0">
                  <span className="mb-1.5 flex flex-wrap items-center gap-2"><strong>{c.op === 'add-item' ? 'Added' : item.commitment === 'excluded' ? 'Withdrawn' : 'Revised'}</strong><Tag category={categoryFor(c)} /></span>
                  {c.op === 'replace-item' && c.before.title !== item.title && <span className="soft block line-through">{c.before.title}</span>}
                  <span className="block font-semibold">{item.title}</span>
                  <span className="recess num soft mt-2 block !rounded-md px-3 py-2">Quote: “{item.evidence[0]?.quote}”</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {setAside.length > 0 && <ul className="soft space-y-1 text-[13px]">{setAside.map((f) => <li key={f.id}>{f.reason}</li>)}</ul>}
      <div className="flex flex-wrap gap-2">
        {approved.length > 0 && <button type="button" className="btn btn-go" onClick={apply}>Apply {approved.length} {approved.length === 1 ? 'change' : 'changes'}</button>}
        <button type="button" className="btn btn-line" onClick={onDiscard}>Discard</button>
      </div>
    </div>
  );
}
