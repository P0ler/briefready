'use client';
import { useState } from 'react';
import type { Category, Item } from '@/lib/schema';
import { CATEGORIES, Tag } from './ui';

type Props = {
  items: Item[];
  active: string | null;
  focus: Category | null;
  /** ids of client replies, so points they changed can be flagged */
  replies: string[];
  onPick: (id: string | null) => void;
  onAccept: (id: string) => void;
  onEdit: (id: string, text: string) => void;
  onReject: (id: string) => void;
};

export function Points(props: Props) {
  const order = CATEGORIES.map((c) => c.id);
  const list = props.items.filter((i) => !props.focus || i.category === props.focus).sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  if (!list.length) return <p className="soft">Nothing here</p>;
  return <ul className="space-y-3">{list.map((item, i) => <Point key={item.id} item={item} delay={Math.min(i, 6) * 45} {...props} />)}</ul>;
}

function Point({ item, delay, replies, active, onPick, onAccept, onEdit, onReject }: Props & { item: Item; delay: number }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const quote = item.evidence.at(-1)?.quote;
  const notes = [item.needsReview && 'Needs your check', item.flags.includes('quote-not-found') && 'No matching quote', item.editedByUser && 'Your wording, not the client’s'].filter(Boolean);
  return (
    <li className="arrive" style={{ '--d': `${delay}ms` } as React.CSSProperties}>
    <div onMouseEnter={() => onPick(item.id)} onMouseLeave={() => onPick(null)} onFocus={() => onPick(item.id)}
      // a point the client's reply touched is flagged once when it appears
      className={`panel p-4 ${replies.includes(item.evidence.at(-1)?.sourceId ?? '') ? 'changed' : ''} ${active === item.id ? '!border-[var(--ink)]' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Tag category={item.category} />
        <span className="ml-auto flex gap-1">
          {item.needsReview && item.evidence.length > 0 && <button type="button" className="btn btn-ink btn-small" onClick={() => onAccept(item.id)}>Accept</button>}
          <button type="button" className="quiet" onClick={() => { setDraft(item.text); setEditing(!editing); }}>{editing ? 'Cancel' : 'Edit'}</button>
          {item.origin !== 'freelancer' && item.category !== 'missing' && <button type="button" className="quiet" onClick={() => onReject(item.id)}>Remove</button>}
        </span>
      </div>
      {editing ? (
        <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) onEdit(item.id, draft.trim()); setEditing(false); }}>
          <label className="sr-only" htmlFor={`edit-${item.id}`}>Edit this point</label>
          <input id={`edit-${item.id}`} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} className="field min-w-0 flex-1 px-3 py-1.5" />
          <button className="btn btn-ink btn-small">Save</button>
        </form>
      ) : (
        <p className="display mt-2 text-base">{item.text}</p>
      )}
      <p className="recess num soft mt-2 !rounded-md px-3 py-2">{quote ? `Quote: “${quote}”` : 'No quote in the client message'}</p>
      {notes.length > 0 && <p className="mt-2 text-[13px] font-semibold text-[var(--accent)]">{notes.join('. ')}</p>}
    </div>
    </li>
  );
}
