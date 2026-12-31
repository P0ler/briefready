'use client';
import { useState } from 'react';
import type { Category, Item } from '@/lib/schema';
import { CATEGORIES, Tag } from './ui';

type Props = {
  items: Item[];
  active: string | null;
  focus: Category | null;
  onPick: (id: string | null) => void;
  onAccept: (id: string) => void;
  onEdit: (id: string, text: string) => void;
  onReject: (id: string) => void;
};

export function Points(props: Props) {
  const order = CATEGORIES.map((c) => c.id);
  const list = props.items.filter((i) => !props.focus || i.category === props.focus).sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  if (!list.length) return <p className="soft p-4">Nothing here</p>;
  return <ul>{list.map((item) => <Point key={item.id} item={item} {...props} />)}</ul>;
}

function Point({ item, active, onPick, onAccept, onEdit, onReject }: Props & { item: Item }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const quote = item.evidence.at(-1)?.quote;
  const notes = [item.needsReview && 'Needs your check', item.flags.includes('quote-not-found') && 'No proof found', item.editedByUser && 'Your wording, not the client’s'].filter(Boolean);
  return (
    <li onMouseEnter={() => onPick(item.id)} onMouseLeave={() => onPick(null)} onFocus={() => onPick(item.id)}
      className={`border-b border-[var(--line)] px-4 py-2.5 last:border-b-0 ${active === item.id ? 'bg-[var(--subtle)]' : ''}`}>
      {editing ? (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) onEdit(item.id, draft.trim()); setEditing(false); }}>
          <label className="sr-only" htmlFor={`edit-${item.id}`}>Edit this point</label>
          <input id={`edit-${item.id}`} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} className="field min-w-0 flex-1 px-2 py-1" />
          <button className="btn btn-ink btn-small">Save</button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <Tag category={item.category} />
          <p className="min-w-40 flex-1 font-medium">{item.text}</p>
          <span className="ml-auto flex gap-1">
            {item.needsReview && item.evidence.length > 0 && <button type="button" className="btn btn-ink btn-small" onClick={() => onAccept(item.id)}>Accept</button>}
            <button type="button" className="quiet" onClick={() => { setDraft(item.text); setEditing(true); }}>Edit</button>
            {item.origin !== 'freelancer' && item.category !== 'missing' && <button type="button" className="quiet" onClick={() => onReject(item.id)}>Remove</button>}
          </span>
        </div>
      )}
      <p className="soft mt-1 border-l-2 border-[var(--line)] pl-2 text-xs">{quote ? `“${quote}”` : 'No proof in the client’s message'}</p>
      {notes.length > 0 && <p className="mt-1 text-xs font-semibold text-[var(--accent)]">{notes.join('. ')}</p>}
    </li>
  );
}
