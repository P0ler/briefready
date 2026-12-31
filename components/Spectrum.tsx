'use client';
import type { Category, Item } from '@/lib/schema';
import { CATEGORIES } from './ui';

/** Filter tabs with counts. */
export function Spectrum({ items, focus, onFocus }: { items: Item[]; focus: Category | null; onFocus: (c: Category | null) => void }) {
  return (
    <div role="group" aria-label="Brief point filter" className="segment">
      <button type="button" aria-pressed={focus === null} onClick={() => onFocus(null)} className="tab">All ({items.length})</button>
      {CATEGORIES.map((c) => {
        const count = items.filter((i) => i.category === c.id).length;
        return count ? <button key={c.id} type="button" aria-pressed={focus === c.id} onClick={() => onFocus(c.id)} className="tab">{c.label} ({count})</button> : null;
      })}
    </div>
  );
}
