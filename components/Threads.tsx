'use client';
import { useEffect, useState } from 'react';

/** A thread from the selected point back to the words that prove it. */
export function Threads({ box, active, version }: { box: React.RefObject<HTMLDivElement | null>; active: string | null; version: unknown }) {
  const [path, setPath] = useState<string | null>(null);
  useEffect(() => {
    const draw = () => {
      const root = box.current;
      const mark = active && root?.querySelector(`[data-mark="${CSS.escape(active)}"]`);
      const card = active && root?.querySelector(`[data-card="${CSS.escape(active)}"]`);
      if (!root || !mark || !card || window.innerWidth < 1024) return setPath(null);
      const o = root.getBoundingClientRect();
      const a = mark.getBoundingClientRect();
      const b = card.getBoundingClientRect();
      if (b.bottom < 0 || b.top > window.innerHeight) return setPath(null);
      const x1 = a.right - o.left, y1 = a.top + a.height / 2 - o.top;
      const x2 = b.left - o.left, y2 = b.top + Math.min(28, b.height / 2) - o.top;
      const bend = Math.max(60, (x2 - x1) / 2);
      setPath(`M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`);
    };
    draw();
    window.addEventListener('scroll', draw, true);
    window.addEventListener('resize', draw);
    return () => {
      window.removeEventListener('scroll', draw, true);
      window.removeEventListener('resize', draw);
    };
  }, [box, active, version]);
  if (!path) return null;
  return (
    <svg className="pointer-events-none absolute inset-0 z-10 hidden h-full w-full overflow-visible lg:block" aria-hidden>
      <path key={active} className="thread" d={path} pathLength={1} />
    </svg>
  );
}
