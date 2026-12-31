'use client';
import type { Category, Item } from '@/lib/schema';
import { CATEGORIES } from './ui';

/** The strip of counts. Each one filters the list. */
export function Spectrum({ items, focus, onFocus }: { items: Item[]; focus: Category | null; onFocus: (c: Category | null) => void }) {
  return (
    <div role="group" aria-label="Show one kind of point" className="flex flex-wrap items-center gap-x-1 gap-y-1">
      {CATEGORIES.map((c) => {
        const count = items.filter((i) => i.category === c.id).length;
        if (!count) return null;
        return (
          <button key={c.id} type="button" aria-pressed={focus === c.id} onClick={() => onFocus(focus === c.id ? null : c.id)}
            className={`cat-${c.id} quiet flex items-center gap-2 ${focus === c.id ? '!bg-[var(--bg)] !text-[var(--fg)]' : ''}`}>
            <span className="dot" aria-hidden />{c.label} <span className="num">{count}</span>
          </button>
        );
      })}
      <span className="num soft ml-auto px-2 text-xs">{items.length} points</span>
    </div>
  );
}
