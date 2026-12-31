'use client';
import type { Category, Item } from '@/lib/schema';
import { CATEGORIES } from './ui';

/** Counts that double as filters. */
export function Spectrum({ items, focus, onFocus }: { items: Item[]; focus: Category | null; onFocus: (c: Category | null) => void }) {
  return (
    <div role="group" aria-label="Show one kind of point" className="flex flex-wrap gap-x-5">
      {CATEGORIES.map((c) => {
        const count = items.filter((i) => i.category === c.id).length;
        if (!count) return null;
        return (
          <button key={c.id} type="button" aria-pressed={focus === c.id} onClick={() => onFocus(focus === c.id ? null : c.id)} className="tab">
            {c.label} <span className="tabular-nums">{count}</span>
          </button>
        );
      })}
    </div>
  );
}
