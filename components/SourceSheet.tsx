'use client';
import type { Category, Item, Source } from '@/lib/schema';

type Props = { source: Source; items: Item[]; active: string | null; focus: Category | null; onPick: (id: string | null) => void };

/** The client's message, unchanged and huge. Only words with proof light up. */
export function SourceSheet({ source, items, active, focus, onPick }: Props) {
  const spans = items.flatMap((item) => item.evidence.filter((e) => e.sourceId === source.id).map((e) => ({ ...e, item })));
  const cuts = [...new Set([0, source.text.length, ...spans.flatMap((s) => [s.start, s.end])])].sort((a, b) => a - b);
  const big = source.kind === 'request';
  return (
    <section aria-label={big ? "Your client's message" : "Your client's reply"} onMouseLeave={() => onPick(null)}>
      <h2 className="mb-3 text-sm soft">{big ? 'They wrote' : 'Then they replied'}</h2>
      <p className="voice whitespace-pre-wrap text-[1.375rem] leading-[2.4]">
        {cuts.slice(0, -1).map((from, i) => {
          const to = cuts[i + 1]!;
          const text = source.text.slice(from, to);
          const hit = spans.filter((s) => s.start <= from && s.end >= to).sort((a, b) => a.end - a.start - (b.end - b.start))[0];
          if (!hit) return <span key={from} className="said">{text}</span>;
          return (
            <mark
              key={from}
              className={`phrase cat-${hit.item.category}`}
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
    </section>
  );
}
