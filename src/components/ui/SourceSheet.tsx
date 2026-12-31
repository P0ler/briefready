'use client';
import type { Category } from './Tag';

export type Highlight = { key: string; start: number; end: number; category: Category; label: string };

type Props = {
  title: string;
  text: string;
  highlights: Highlight[];
  active: string | null;
  focus?: Category | null;
  showRule?: boolean;
  onPick: (key: string | null) => void;
  /** Click or Enter on a phrase. */
  onOpen?: (key: string) => void;
};

/** The client's message, unchanged. Only words with proof light up. */
export function SourceSheet({ title, text, highlights, active, focus = null, showRule = false, onPick, onOpen }: Props) {
  const cuts = [...new Set([0, text.length, ...highlights.flatMap((h) => [h.start, h.end])])].sort((a, b) => a - b);
  const starts = [...new Set(highlights.map((h) => h.start))].sort((a, b) => a - b);
  return (
    <section className="recess p-5" aria-label={title} onMouseLeave={() => onPick(null)}>
      <h2 className="mb-3 flex justify-between gap-3 border-b border-[var(--line)] pb-3 text-base">
        {title}
        <span className="num soft text-xs font-normal">{text.trim().split(/\s+/).length} words</span>
      </h2>
      <p className="panel whitespace-pre-wrap p-4 text-base leading-8">
        {cuts.slice(0, -1).map((from, i) => {
          const to = cuts[i + 1]!;
          const part = text.slice(from, to);
          const hit = highlights.filter((h) => h.start <= from && h.end >= to).sort((a, b) => a.end - a.start - (b.end - b.start))[0];
          if (!hit) return <span key={from} className="said">{part}</span>;
          return (
            <mark
              key={from}
              className={`phrase cat-${hit.category}`}
              // inked in reading order; the total wait is capped
              style={{ '--d': `${150 + Math.min(starts.indexOf(hit.start), 7) * 110}ms` } as React.CSSProperties}
              data-on={active === hit.key}
              data-dim={focus !== null && focus !== hit.category}
              tabIndex={0}
              role="button"
              aria-label={`${part}: proof for "${hit.label}"`}
              onClick={() => (onOpen ?? onPick)(hit.key)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (onOpen ?? onPick)(hit.key); } }}
              onFocus={() => onPick(hit.key)}
              onMouseEnter={() => onPick(hit.key)}
            >
              {part}
            </mark>
          );
        })}
      </p>
      {showRule && (
        <div className="recess mt-3 !bg-[var(--container)] p-3">
          <p className="num">Quote check rule</p>
          <p className="soft mt-1 text-[13px]">Plain code looks for every quote in this exact text. If it is not there, the claim is set aside.</p>
        </div>
      )}
    </section>
  );
}
