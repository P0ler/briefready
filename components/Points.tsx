'use client';
import { useState } from 'react';
import type { Item } from '@/lib/schema';
import { CATEGORIES } from './ui';

type Props = {
  items: Item[];
  active: string | null;
  onPick: (id: string) => void;
  onAccept: (id: string) => void;
  onEdit: (id: string, text: string) => void;
  onReject: (id: string) => void;
};

export function Points(props: Props) {
  return (
    <div className="space-y-9">
      {CATEGORIES.map((c) => {
        const list = props.items.filter((i) => i.category === c.id);
        return (
          <section key={c.id} className={`cat-${c.id}`} aria-labelledby={`h-${c.id}`}>
            <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
              <h2 id={`h-${c.id}`} className="flex items-center gap-2 text-2xl font-bold">
                <span className="grid size-7 place-items-center rounded-[3px] bg-[var(--cat)] text-[var(--ink)]"><c.icon size={17} strokeWidth={2.6} aria-hidden /></span>
                {c.label} <span className="tabular-nums text-[var(--on-desk-soft)]">{list.length}</span>
              </h2>
              <p className="text-sm text-[var(--on-desk-soft)]">{c.hint}</p>
            </div>
            {list.length === 0 ? (
              <p className="rounded-[4px] border border-[var(--desk-line)] px-4 py-3 text-sm text-[var(--on-desk-soft)]">Nothing here.</p>
            ) : (
              <ul className="space-y-2.5">
                {list.map((item) => <Point key={item.id} item={item} {...props} />)}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

function Point({ item, active, onPick, onAccept, onEdit, onReject }: Props & { item: Item }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const quote = item.evidence.at(-1)?.quote;
  return (
    <li
      data-card={item.id}
      onMouseEnter={() => onPick(item.id)}
      onFocus={() => onPick(item.id)}
      className={`paper px-4 py-3.5 transition-transform duration-200 ${active === item.id ? 'lg:-translate-x-2' : ''}`}
    >
      {editing ? (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) onEdit(item.id, draft.trim()); setEditing(false); }}>
          <label className="sr-only" htmlFor={`edit-${item.id}`}>Edit this point</label>
          <input id={`edit-${item.id}`} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} className="min-w-0 flex-1 rounded-[3px] border border-[var(--ink-soft)] px-2 py-1.5" />
          <button className="btn btn-ink btn-small">Save</button>
        </form>
      ) : (
        <p className="text-[1.05rem] font-semibold leading-snug">{item.text}</p>
      )}
      {quote && <p className="voice mt-1 italic soft">“{quote}”</p>}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        {item.needsReview && <span className="tag cat-unclear">Needs your check</span>}
        {item.flags.includes('quote-not-found') && <span className="tag cat-missing">No proof found</span>}
        {item.editedByUser && <span className="soft">Edited by you, not the client’s words</span>}
        <span className="ml-auto flex gap-1">
          {item.needsReview && item.evidence.length > 0 && <button type="button" className="btn btn-ink btn-small" onClick={() => onAccept(item.id)}>Accept</button>}
          <button type="button" className="btn btn-small soft hover:underline" onClick={() => { setDraft(item.text); setEditing(!editing); }}>{editing ? 'Cancel' : 'Edit'}</button>
          {item.origin !== 'freelancer' && item.category !== 'missing' && <button type="button" className="btn btn-small soft hover:underline" onClick={() => onReject(item.id)}>Remove</button>}
        </span>
      </div>
    </li>
  );
}
