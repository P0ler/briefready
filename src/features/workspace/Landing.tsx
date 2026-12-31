'use client';
import { useState } from 'react';
import { SourceSheet, Tag } from '@/components/ui';
import { activeItems, categoryOf, highlightsFor } from './selectors';
import { exampleState } from './example';

export function Landing({ onPaste, onExample }: { onPaste: () => void; onExample: () => void }) {
  const [active, setActive] = useState<string | null>(null);
  // a made-up message, checked by the same engine as a real one
  const [demo] = useState(exampleState);
  return (
    <main className="enter">
      <section className="mx-auto grid max-w-[80rem] items-center gap-8 px-6 py-12 lg:grid-cols-[5fr_7fr]">
        <div className="space-y-6">
          <h1 className="text-[32px] leading-9 sm:text-[44px] sm:leading-[48px]">See what your client actually agreed to</h1>
          <p className="soft max-w-[40rem] text-base">AI proposes brief points from a client’s message, and plain code checks that each quote really appears in what they wrote. Built for freelancers, small agencies and student teams before they name a price.</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn btn-ink px-6" onClick={onPaste}>Paste client message</button>
            <button type="button" className="btn btn-line px-6" onClick={onExample}>Try the full example</button>
          </div>
        </div>
        <SourceSheet title="Source client message" text={demo.sources[0]!.text} highlights={highlightsFor(demo, demo.sources[0]!)} active={active} onPick={setActive} showRule />
      </section>
      <section className="border-y border-[var(--line)] bg-[var(--low)] py-12">
        <div className="mx-auto max-w-[80rem] space-y-6 px-6">
          <div>
            <h2 className="text-[28px] leading-[34px]">The points it proposes</h2>
            <p className="soft">The message above is made up. Point at a highlighted phrase to find its point.</p>
          </div>
          <ul className="grid gap-3 lg:grid-cols-2">
            {activeItems(demo).map((i) => (
              <li key={i.id} className={`panel flex items-center gap-3 px-4 py-3 ${active === i.id ? '!border-[var(--ink)]' : ''}`}>
                <span className="w-24 shrink-0"><Tag category={categoryOf(demo, i)} /></span><span className="font-semibold">{i.title}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}
