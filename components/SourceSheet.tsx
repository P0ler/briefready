'use client';
import type { Category, Item, Source } from '@/lib/schema';

type Props = { source: Source; items: Item[]; active: string | null; focus: Category | null; onPick: (id: string | null) => void };

/** The client's message, unchanged and huge. Only words with proof light up. */
export function SourceSheet({ source, items, active, focus, onPick }: Props) {
  const spans = items.flatMap((item) => item.evidence.filter((e) => e.sourceId === source.id).map((e) => ({ ...e, item })));
  const cuts = [...new Set([0, source.text.length, ...spans.flatMap((s) => [s.start, s.end])])].sort((a, b) => a - b);
  const big = source.kind === 'request';
  const starts = [...new Set(spans.map((s) => s.start))].sort((a, b) => a - b);
  return (
    <section className="recess p-5" aria-label={big ? "Your client's message" : "Your client's reply"} onMouseLeave={() => onPick(null)}>
      <h2 className="mb-3 flex justify-between gap-3 border-b border-[var(--line)] pb-3 text-base">
        {big ? 'Source client message' : 'Client reply'}
        <span className="num soft text-xs font-normal">{source.text.trim().split(/\s+/).length} words</span>
      </h2>
      <p className="panel whitespace-pre-wrap p-4 text-base leading-8">
        {cuts.slice(0, -1).map((from, i) => {
          const to = cuts[i + 1]!;
          const text = source.text.slice(from, to);
          const hit = spans.filter((s) => s.start <= from && s.end >= to).sort((a, b) => a.end - a.start - (b.end - b.start))[0];
          if (!hit) return <span key={from} className="said">{text}</span>;
          return (
            <mark
              key={from}
              className={`phrase cat-${hit.item.category}`}
              // inked in reading order; the total wait is capped
              style={{ '--d': `${150 + Math.min(starts.indexOf(hit.start), 7) * 110}ms` } as React.CSSProperties}
              data-on={active === hit.item.id}
              data-dim={focus !== null && focus !== hit.item.category}
              tabIndex={0}
              role="button"
              aria-label={`${text}: proof for "${hit.item.text}"`}
              onClick={() => onPick(hit.item.id)}
              onFocus={() => onPick(hit.item.id)}
              onMouseEnter={() => onPick(hit.item.id)}
            >
              {text}
            </mark>
          );
        })}
      </p>
      {big && <div className="recess mt-3 !bg-[var(--container)] p-3"><p className="num">Quote check rule</p><p className="soft mt-1 text-[13px]">Plain code looks for every quote in this exact text. If it is not there, the point cannot be marked Confirmed.</p></div>}
    </section>
  );
}
