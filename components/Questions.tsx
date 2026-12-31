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
    <div className="recess space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base">
          {blocking ? `${blocking} ${blocking === 1 ? 'thing blocks' : 'things block'} your price quote` : 'Nothing blocks your price quote'}
        </h2>
        {open.length > 0 && <CopyButton text={message} label="Copy all for the client" className="btn btn-line btn-small" />}
      </div>
      <ul className="space-y-2">
        {open.map((q) => <QuestionCard key={q.id} q={q} onAnswer={onAnswer} />)}
      </ul>
      {done.length > 0 && (
        <div>
          <h3 className="mb-2 mt-6 text-lg font-semibold">Answered</h3>
          <ul className="space-y-2">
            {done.map((q) => <li key={q.id} className="border border-[var(--desk-line)] px-4 py-3"><p className="text-[var(--on-desk-soft)]">{q.text}</p><p className="font-semibold">{q.answer}</p></li>)}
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
    <li className="paper p-4">
      <span className={`tag ${cls}`}>{label}</span>
      {q.aiFound && <span className="ml-2 text-sm soft">AI’s guess at importance</span>}
      <p className="mt-1.5 font-semibold">{q.text}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {q.options.map((o) => <button type="button" key={o} className="btn btn-line btn-small" onClick={() => onAnswer(q.id, o)}>{o}</button>)}
      </div>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onAnswer(q.id, text.trim()); }}>
        <label className="sr-only" htmlFor={`a-${q.id}`}>Your note for: {q.text}</label>
        <input id={`a-${q.id}`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Or note your own answer" className="field min-w-0 flex-1 px-3 py-1.5 text-sm" />
        <button className="btn btn-ink btn-small" disabled={!text.trim()}>Note</button>
      </form>
    </li>
  );
}
