'use client';
import { useState } from 'react';
import type { ProposedChange } from '@/lib/schema';
import { MAX_INPUT } from '@/lib/schema';
import { Tag } from './ui';

const OP = { add: 'Added', revise: 'Revised', remove: 'Removed' } as const;

type Props = {
  changes: ProposedChange[] | null;
  busy: boolean;
  isExample: boolean;
  exampleReply: string;
  onRead: (reply: string) => void;
  onApply: (approved: ProposedChange[]) => void;
  onDiscard: () => void;
};

export function ReplyPanel({ changes, busy, isExample, exampleReply, onRead, onApply, onDiscard }: Props) {
  const [reply, setReply] = useState(isExample ? exampleReply : '');
  const [skip, setSkip] = useState<string[]>([]);
  if (changes) {
    const approved = changes.filter((c) => !skip.includes(c.id));
    return (
      <div className="space-y-3">
        <h2 className="text-2xl font-bold">{changes.length ? 'Check each change' : 'No change found with proof'}</h2>
        <ul className="space-y-2.5">
          {changes.map((c) => (
            <li key={c.id} className="paper px-4 py-4">
              <label className="flex cursor-pointer gap-3">
                <input type="checkbox" className="mt-1 size-5 accent-[var(--desk)]" checked={!skip.includes(c.id)} onChange={() => setSkip((s) => (s.includes(c.id) ? s.filter((x) => x !== c.id) : [...s, c.id]))} />
                <span className="min-w-0">
                  <span className="mb-1.5 flex flex-wrap items-center gap-2"><strong>{OP[c.op]}</strong><Tag category={c.after.category} /></span>
                  {c.before && c.before.text !== c.after.text && <span className="soft block line-through">{c.before.text}</span>}
                  <span className="block font-semibold">{c.after.text}</span>
                  <span className="voice soft block italic">“{c.evidence.quote}”</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          {approved.length > 0 && <button type="button" className="btn btn-go" onClick={() => onApply(approved)}>Apply {approved.length} {approved.length === 1 ? 'change' : 'changes'}</button>}
          <button type="button" className="btn btn-line" onClick={onDiscard}>Discard</button>
        </div>
      </div>
    );
  }
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (reply.trim()) onRead(reply.trim()); }}>
      <h2 className="text-2xl font-bold">Client replied?</h2>
      <p className="text-[var(--on-desk-soft)]">Paste it here. Nothing changes until you approve it.</p>
      <label className="sr-only" htmlFor="reply">Client reply</label>
      <textarea id="reply" rows={6} maxLength={MAX_INPUT} value={reply} readOnly={isExample} onChange={(e) => setReply(e.target.value)} className="paper voice w-full p-4 text-lg" />
      {isExample && <p className="text-sm text-[var(--on-desk-soft)]">Saved example reply. No AI is used for it.</p>}
      <button className="btn btn-go" disabled={busy || !reply.trim()}>{busy ? 'Reading the reply…' : 'Find the changes'}</button>
    </form>
  );
}
