'use client';
import { useEffect, useRef } from 'react';
import type { ProjectState } from '@/lib/contracts';
import { CATEGORY_LABEL, type Category } from '@/components/ui';
import { activeItems, categoryOf, highlightsFor } from './selectors';

const COLUMNS: Category[] = ['confirmed', 'unclear', 'excluded'];
// Where each card drifts to when it leaves the message, as fractions of the stage.
const SCATTER = [[.13, .2], [.8, .16], [.3, .72], [.84, .56], [.16, .5], [.6, .78], [.55, .2]] as const;
const CAPTIONS = [
  ['Every claim has to be in their words', 'Scroll to watch one message become a brief'],
  ['Each quoted phrase becomes a point', 'Plain code finds the quote in the message, or the point is dropped'],
  ['Sorted by what you can rely on', 'Hedged words such as “maybe” never count as agreed'],
  ['A brief you can price', 'You accept each point before it counts'],
] as const;

const ease = (from: number, to: number, p: number) => {
  const t = Math.min(1, Math.max(0, (p - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** A pinned scene driven by scroll: the message's proven phrases lift off, sort and stack into a brief. */
export function Stage({ demo, onPaste, onExample }: { demo: ProjectState; onPaste: () => void; onExample: () => void }) {
  const track = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const source = demo.sources[0]!;
  const highlights = highlightsFor(demo, source).sort((a, b) => a.start - b.start);
  const cards = activeItems(demo)
    .map((item) => ({ id: item.id, title: item.title, category: categoryOf(demo, item) }))
    .sort((a, b) => COLUMNS.indexOf(a.category) - COLUMNS.indexOf(b.category));

  useEffect(() => {
    const root = track.current!, box = stage.current!;
    let frame = 0;
    function draw() {
      frame = 0;
      const { top, height } = root.getBoundingClientRect();
      const run = height - box.offsetHeight;
      const p = Math.min(1, Math.max(0, (box.getBoundingClientRect().top - top) / run));
      const area = box.getBoundingClientRect();
      const { width: w, height: h } = area;
      const lift = ease(.1, .34, p), sort = ease(.4, .6, p), stack = ease(.7, .9, p);
      const caption = p < .14 ? 0 : p < .46 ? 1 : p < .76 ? 2 : 3;
      box.dataset.caption = String(caption);
      box.style.setProperty('--intro', String(1 - ease(.08, .2, p)));
      box.style.setProperty('--sheet', String(1 - ease(.14, .4, p)));
      box.style.setProperty('--sorted', String(ease(.52, .62, p) * (1 - stack)));
      box.style.setProperty('--brief', String(ease(.8, .92, p)));
      box.toggleAttribute('data-gone', p > .18);
      box.toggleAttribute('data-done', p > .84);
      const counts: Partial<Record<Category, number>> = {};
      box.querySelectorAll<HTMLElement>('[data-card]').forEach((card, i) => {
        const id = card.dataset.card!, category = card.dataset.category as Category;
        const row = counts[category] ?? 0;
        counts[category] = row + 1;
        const phrase = box.querySelector(`[data-phrase="${id}"]`)?.getClientRects()[0];
        const fromX = phrase ? phrase.left - area.left + phrase.width / 2 : w / 2;
        const fromY = phrase ? phrase.top - area.top + phrase.height / 2 : h / 2;
        const [sx, sy] = SCATTER[i % SCATTER.length]!;
        const colX = w * (.22 + .28 * COLUMNS.indexOf(category)), colY = h * .28 + row * 92;
        const endX = w / 2, endY = h * .19 + i * Math.min(58, h * .082);
        const x = mix(mix(mix(fromX, w * sx, lift), colX, sort), endX, stack);
        const y = mix(mix(mix(fromY, h * sy, lift), colY, sort), endY, stack);
        const tilt = (i % 2 ? 1 : -1) * 7 * lift * (1 - sort);
        card.style.opacity = String(ease(.1, .18, p));
        card.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) rotate(${tilt}deg) scale(${mix(.7, 1, lift)})`;
        card.style.width = `${mix(mix(250, w * .25, sort), Math.min(520, w * .5), stack)}px`;
      });
    }
    const onScroll = () => { frame ||= requestAnimationFrame(draw); };
    draw();
    document.fonts.ready.then(onScroll);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(frame); };
  }, []);

  const cuts = [...new Set([0, source.text.length, ...highlights.flatMap((x) => [x.start, x.end])])].sort((a, b) => a - b);

  return (
    <section ref={track} className="stage-track" aria-label="How a message becomes a brief">
      <div ref={stage} className="stage" data-caption="0">
        <div className="stage-intro">
          <h1 className="mega" aria-label="See what your client actually agreed to">
            {'See what your client actually agreed to'.split(' ').map((word, i) => (
              <span key={word} aria-hidden className="word" style={{ '--d': `${i * 70}ms` } as React.CSSProperties}>{word}{' '}</span>
            ))}
          </h1>
          <div className="stage-actions">
            <button type="button" className="btn btn-paper btn-xl" onClick={onPaste}>Paste client message</button>
            <button type="button" className="btn btn-ghost btn-xl" onClick={onExample}>Try the full example</button>
          </div>
        </div>
        <p className="stage-message">
          {cuts.slice(0, -1).map((from, i) => {
            const to = cuts[i + 1]!;
            const hit = highlights.find((x) => x.start <= from && x.end >= to);
            const part = source.text.slice(from, to);
            // proven phrases are inked in reading order, after the headline
            return hit ? <mark key={from} className={`cat-${hit.category}`} data-phrase={hit.key} style={{ '--d': `${700 + highlights.indexOf(hit) * 140}ms` } as React.CSSProperties}>{part}</mark> : <span key={from}>{part}</span>;
          })}
          <span className="stage-note">A made-up client message</span>
        </p>
        <div className="stage-columns" aria-hidden>
          {COLUMNS.map((c) => <span key={c} className={`tag cat-${c}`}>{CATEGORY_LABEL[c]}</span>)}
        </div>
        <ul>
          {cards.map((c) => (
            <li key={c.id} data-card={c.id} data-category={c.category} className={`stage-card cat-${c.category}`}>
              <span>{CATEGORY_LABEL[c.category]}</span>{c.title}
            </li>
          ))}
        </ul>
        <div className="stage-rail" aria-hidden>{CAPTIONS.map(([title], i) => <i key={title} data-step={i} />)}</div>
        <div className="stage-captions">
          {CAPTIONS.map(([title, text], i) => (
            <div key={title} data-step={i}><p className="display">{title}</p><p>{text}</p></div>
          ))}
        </div>
        <div className="stage-end"><button type="button" className="btn btn-paper btn-xl" onClick={onExample}>Open this brief</button></div>
      </div>
    </section>
  );
}
