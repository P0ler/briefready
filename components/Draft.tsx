'use client';
import { useState } from 'react';
import type { Project } from '@/lib/schema';
import { orderQuestions } from '@/lib/engine/priority';
import { CopyButton } from './ui';

/** A ready-to-send reply built from the open questions the freelancer keeps ticked. */
export function Draft({ project }: { project: Project }) {
  const [skip, setSkip] = useState<string[]>([]);
  const open = orderQuestions(project.questions).filter((q) => q.status === 'open');
  const chosen = open.filter((q) => !skip.includes(q.id));
  const intro = 'Hi, thanks for your message. Before I give you a price and timeline, could you confirm a few details?';
  const lines = chosen.map((q, i) => `${i + 1}. ${q.text}${q.options.length ? ` (${q.options.join(' / ')})` : ''}`);
  return (
    <section className="panel p-5" aria-labelledby="draft-title">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-3">
        <h2 id="draft-title" className="text-base">Client reply draft</h2>
        {chosen.length > 0 && <CopyButton text={`${intro}\n\n${lines.join('\n')}`} label="Copy questions" className="btn btn-ink btn-small" />}
      </div>
      {open.length === 0 ? (
        <p className="soft mt-3">No open questions left</p>
      ) : (
        <div className="recess mt-3 space-y-3 p-4">
          <p className="text-base">{intro}</p>
          <ul className="space-y-1.5">
            {open.map((q) => (
              <li key={q.id}>
                <label className={`flex min-h-11 cursor-pointer gap-2.5 ${skip.includes(q.id) ? 'soft line-through' : ''}`}>
                  <input type="checkbox" className="size-5 shrink-0 accent-[#18181b]" checked={!skip.includes(q.id)} onChange={() => setSkip((s) => (s.includes(q.id) ? s.filter((x) => x !== q.id) : [...s, q.id]))} />
                  <span>{q.text}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
