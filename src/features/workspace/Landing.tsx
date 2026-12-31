'use client';
import { useState } from 'react';
import { CATEGORY_LABEL, SourceSheet } from '@/components/ui';
import { activeItems, categoryOf, highlightsFor } from './selectors';
import { exampleState } from './example';
import { Stage } from './Stage';
import { BriefPreview } from './BriefPreview';

// Made-up phrases of the kind that hide decisions.
const SAID = ['make it modern', 'something like that other site', 'maybe later', 'before Diwali', 'budget is flexible', 'you decide the colours'];

const STEPS = [
  ['Paste it', 'Drop in the email or chat exactly as your client wrote it. Their words are never rewritten.'],
  ['Check the proof', 'Each point is tied to a quote, and plain code looks for that quote in the message. No match, no point.'],
  ['Ask what is missing', 'Get the questions that block your price first, send them yourself, then paste the reply and approve the changes.'],
] as const;

export function Landing({ onPaste, onExample }: { onPaste: () => void; onExample: () => void }) {
  const [active, setActive] = useState<string | null>(null);
  // a made-up message, checked by the same engine as a real one
  const [demo] = useState(exampleState);
  const items = activeItems(demo);
  const picked = items.find((i) => i.id === active);
  // The pinned scene needs room and motion; everyone else gets the still page.
  const [cinematic] = useState(() => window.matchMedia('(min-width: 960px) and (min-height: 620px) and (prefers-reduced-motion: no-preference)').matches);
  return (
    <main>
      {cinematic ? <Stage demo={demo} onPaste={onPaste} onExample={onExample} /> : (
      <section className="mx-auto max-w-[80rem] px-6 pb-20 pt-8 sm:pt-10">
        {/* headline and actions share a row, so the client's message shows on the first screen */}
        <div className="grid items-end gap-8 lg:grid-cols-[7fr_5fr]">
          <h1 className="mega">
            <span className="rise">See what your</span>
            <span className="rise" style={{ '--d': '90ms' } as React.CSSProperties}>client <em className="swipe">actually</em></span>
            <span className="rise" style={{ '--d': '180ms' } as React.CSSProperties}>agreed to</span>
          </h1>
          <div className="rise space-y-5" style={{ '--d': '280ms' } as React.CSSProperties}>
            <p className="soft max-w-[34rem] text-base leading-6">AI proposes brief points from a client’s message, and plain code checks that each quote really appears in what they wrote. For freelancers, small agencies and student teams, before they name a price.</p>
            <div className="flex flex-wrap gap-3">
              <button type="button" className="btn btn-ink btn-xl" onClick={onPaste}>Paste client message</button>
              <button type="button" className="btn btn-line btn-xl" onClick={onExample}>Try the full example</button>
            </div>
          </div>
        </div>
        <div className="hero-sheet rise mt-8" style={{ '--d': '380ms' } as React.CSSProperties}>
          <SourceSheet title="A made-up client message" text={demo.sources[0]!.text} highlights={highlightsFor(demo, demo.sources[0]!)} active={active} onPick={setActive} />
          <p className="hero-proof" role="status">
            {picked ? <><span className={`tag cat-${categoryOf(demo, picked)}`}>{CATEGORY_LABEL[categoryOf(demo, picked)]}</span> {picked.title}</> : 'Point at a highlighted phrase to see what it proves'}
          </p>
        </div>
      </section>
      )}

      <div className="band px-6 py-8">
        <ul className="said-list mx-auto max-w-[77rem]" aria-label="Things clients say that hide decisions">
          {SAID.map((s) => <li key={s}>“{s}”</li>)}
        </ul>
      </div>

      {!cinematic && <>
      <section className="mx-auto grid max-w-[80rem] gap-12 px-6 py-28 lg:grid-cols-[5fr_7fr]">
        <h2 className="huge self-start lg:sticky lg:top-24">From a vague message to a brief you can price</h2>
        <ol>
          {STEPS.map(([title, text], i) => (
            <li key={title} className="grid grid-cols-[auto_1fr] gap-6 border-t-2 border-[var(--ink)] py-12">
              <span className="numeral">{i + 1}</span>
              <div><h3 className="text-3xl leading-9">{title}</h3><p className="soft mt-3 max-w-[30rem] text-lg leading-7">{text}</p></div>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-t border-[var(--line)] bg-[var(--surface)] px-6 py-28">
        <div className="mx-auto max-w-[77rem]">
          <h2 className="huge max-w-[52rem]">One message, sorted by what you can rely on</h2>
          <dl className="mt-12">
            {(Object.keys(CATEGORY_LABEL) as (keyof typeof CATEGORY_LABEL)[]).map((category) => {
              const lines = category === 'suggested'
                ? demo.recommendations.map((r) => r.title)
                : items.filter((i) => categoryOf(demo, i) === category).map((i) => i.title);
              return lines.length > 0 && (
                <div key={category} className="grid gap-4 border-t border-[var(--line)] py-6 sm:grid-cols-[12rem_1fr]">
                  <dt><span className={`tag cat-${category}`}>{CATEGORY_LABEL[category]}</span></dt>
                  <dd className="space-y-2">{lines.map((line) => <p key={line} className="display text-2xl leading-8">{line}</p>)}</dd>
                </div>
              );
            })}
          </dl>
        </div>
      </section>
      </>}

      <BriefPreview demo={demo} onOpen={onExample} />

      <section className="band px-6 py-28">
        <div className="mx-auto max-w-[77rem]">
        <h2 className="mega mega-end max-w-[52rem]">Price it after they agree</h2>
        <div className="mt-12 flex flex-wrap gap-3">
          <button type="button" className="btn btn-paper btn-xl" onClick={onPaste}>Paste client message</button>
          <button type="button" className="btn btn-ghost btn-xl" onClick={onExample}>Try the full example</button>
        </div>
        </div>
      </section>
    </main>
  );
}
