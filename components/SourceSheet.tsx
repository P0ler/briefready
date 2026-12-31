'use client';
import type { Item, Source } from '@/lib/schema';

/** The client's message, unchanged, with each proven span inked in its category colour. */
export function SourceSheet({ source, items, active, onPick }: { source: Source; items: Item[]; active: string | null; onPick: (id: string) => void }) {
  const spans = items.flatMap((item) => item.evidence.filter((e) => e.sourceId === source.id).map((e) => ({ ...e, item })));
  const cuts = [...new Set([0, source.text.length, ...spans.flatMap((s) => [s.start, s.end])])].sort((a, b) => a - b);
  let n = 0;
  return (
    <article className="paper px-6 py-7 sm:px-9 sm:py-9">
      <h2 className="mb-4 text-sm font-semibold soft">{source.kind === 'request' ? "Your client's message" : "Your client's reply"}</h2>
      <p className="voice whitespace-pre-wrap text-[1.45rem] leading-[1.75] sm:text-[1.7rem]">
        {cuts.slice(0, -1).map((from, i) => {
          const to = cuts[i + 1]!;
          const text = source.text.slice(from, to);
          // the narrowest span wins when quotes overlap
          const hit = spans.filter((s) => s.start <= from && s.end >= to).sort((a, b) => a.end - a.start - (b.end - b.start))[0];
          if (!hit) return <span key={from}>{text}</span>;
          return (
            <mark
              key={from}
              className={`ink cat-${hit.item.category}`}
              style={{ '--d': `${200 + n++ * 130}ms` } as React.CSSProperties}
              data-mark={hit.item.id}
              data-on={active === hit.item.id}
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
    </article>
  );
}
