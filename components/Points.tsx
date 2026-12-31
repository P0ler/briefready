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
  if (!list.length) return <p className="soft">Nothing here</p>;
  return <ul>{list.map((item) => <Point key={item.id} item={item} {...props} />)}</ul>;
}

function Point({ item, active, onPick, onAccept, onEdit, onReject }: Props & { item: Item }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const quote = item.evidence.at(-1)?.quote;
  const notes = [item.needsReview && 'Needs your check', item.flags.includes('quote-not-found') && 'No proof found', item.editedByUser && 'Your wording, not the client’s'].filter(Boolean);
  return (
    <li onMouseEnter={() => onPick(item.id)} onMouseLeave={() => onPick(null)} onFocus={() => onPick(item.id)}
      className={`row grid gap-x-4 gap-y-1 border-t border-[var(--rule)] py-3 sm:grid-cols-[6rem_1fr_auto] sm:items-baseline ${active === item.id ? 'bg-[#f7f7f7]' : ''}`}>
      <Tag category={item.category} />
      <div className="min-w-0">
        {editing ? (
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) onEdit(item.id, draft.trim()); setEditing(false); }}>
            <label className="sr-only" htmlFor={`edit-${item.id}`}>Edit this point</label>
            <input id={`edit-${item.id}`} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} className="field min-w-0 flex-1 px-2 py-1" />
            <button className="btn btn-ink btn-small">Save</button>
          </form>
        ) : (
          <p>{item.text}</p>
        )}
        {quote && <p className="voice text-sm soft">「{quote}」</p>}
        {notes.length > 0 && <p className="text-sm font-medium">{notes.join('. ')}</p>}
      </div>
      <div className="flex gap-3">
        {item.needsReview && item.evidence.length > 0 && <button type="button" className="btn btn-ink btn-small" onClick={() => onAccept(item.id)}>Accept</button>}
        <span className="actions flex gap-3">
          <button type="button" className="quiet" onClick={() => { setDraft(item.text); setEditing(!editing); }}>{editing ? 'Cancel' : 'Edit'}</button>
          {item.origin !== 'freelancer' && item.category !== 'missing' && <button type="button" className="quiet" onClick={() => onReject(item.id)}>Remove</button>}
        </span>
      </div>
    </li>
  );
}
