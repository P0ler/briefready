'use client';
import { useState } from 'react';
import type { Project, Question } from '@/lib/schema';
import { orderQuestions, blockers } from '@/lib/engine/priority';
import { CopyButton } from './ui';

const IMPACT = { blocker: ['Blocks your price quote', 'cat-missing'], effort: ['Changes the effort', 'cat-unclear'], detail: ['Small detail', 'cat-suggested'] } as const;

export function Questions({ project, onAnswer }: { project: Project; onAnswer: (id: string, answer: string) => void }) {
  const ordered = orderQuestions(project.questions);
  const open = ordered.filter((q) => q.status === 'open');
  const done = ordered.filter((q) => q.status === 'answered');
  const off = ordered.filter((q) => q.status === 'off');
  const blocking = blockers(project).length;
  const message = open.map((q, i) => `${i + 1}. ${q.text}${q.options.length ? ` (${q.options.join(' / ')})` : ''}`).join('\n');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold">
          {blocking ? `${blocking} ${blocking === 1 ? 'thing blocks' : 'things block'} your price quote` : 'Nothing blocks your price quote'}
        </h2>
        {open.length > 0 && <CopyButton text={message} label="Copy all for the client" className="btn btn-go" />}
      </div>
      <ul className="space-y-2.5">
        {open.map((q) => <QuestionCard key={q.id} q={q} onAnswer={onAnswer} />)}
      </ul>
      {done.length > 0 && (
        <div>
          <h3 className="mb-2 mt-6 text-lg font-semibold">Answered</h3>
          <ul className="space-y-2">
            {done.map((q) => <li key={q.id} className="rounded-[4px] border border-[var(--desk-line)] px-4 py-3"><p className="text-[var(--on-desk-soft)]">{q.text}</p><p className="font-semibold">{q.answer}</p></li>)}
          </ul>
        </div>
      )}
      {off.length > 0 && (
        <div>
          <h3 className="mb-2 mt-6 text-lg font-semibold">No longer needed</h3>
          <ul className="space-y-1 text-[var(--on-desk-soft)]">{off.map((q) => <li key={q.id} className="line-through">{q.text}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

function QuestionCard({ q, onAnswer }: { q: Question; onAnswer: (id: string, answer: string) => void }) {
  const [text, setText] = useState('');
  const [label, cls] = IMPACT[q.impact];
  return (
    <li className="paper px-4 py-4">
      <span className={`tag ${cls}`}>{label}</span>
      {q.aiFound && <span className="ml-2 text-sm soft">AI’s guess at importance</span>}
      <p className="mt-2 text-[1.08rem] font-semibold leading-snug">{q.text}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {q.options.map((o) => <button type="button" key={o} className="btn btn-line btn-small" onClick={() => onAnswer(q.id, o)}>{o}</button>)}
      </div>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onAnswer(q.id, text.trim()); }}>
        <label className="sr-only" htmlFor={`a-${q.id}`}>Your note for: {q.text}</label>
        <input id={`a-${q.id}`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Or note your own answer" className="min-w-0 flex-1 rounded-[3px] border border-[oklch(0.6_0.04_268)] px-2 py-1.5 text-sm placeholder:text-[var(--ink-soft)]" />
        <button className="btn btn-ink btn-small" disabled={!text.trim()}>Note</button>
      </form>
    </li>
  );
}
