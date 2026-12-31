'use client';
import { useRef, useState } from 'react';
import type { Decision, ProjectState } from '@/lib/contracts';
import { compileArtifacts, prioritizeDecisions, resolveDecision } from '@/lib/engine';
import { CopyButton } from '@/components/ui';
import { ReplyPanel } from './ReplyPanel';
import type { Workspace } from './useWorkspace';

const IMPACT = {
  'quote-blocking': ['Blocks your price quote', 'cat-missing'],
  'effort-shaping': ['Changes the effort', 'cat-unclear'],
  detail: ['Small detail', 'cat-suggested'],
} as const;

export function QuestionsView({ project, workspace }: { project: ProjectState; workspace: Workspace }) {
  const ordered = prioritizeDecisions(project.decisions);
  const open = ordered.filter((d) => d.status === 'open');
  const done = ordered.filter((d) => d.status === 'resolved');
  const off = ordered.filter((d) => d.status === 'deactivated');
  // Answering or reopening removes the button that was used, so keep keyboard focus in the list.
  const heading = useRef<HTMLHeadingElement>(null);
  const update: Workspace['update'] = (...changes) => { workspace.update(...changes); heading.current?.focus({ preventScroll: true }); };
  const blocking = open.filter((d) => d.impact === 'quote-blocking').length;
  return (
    <main className="enter mx-auto max-w-[80rem] space-y-6 px-6 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] leading-[34px]">What to ask before naming a price</h1>
          <p className="soft">Answer what you already know, then send the rest to your client</p>
        </div>
        <button type="button" className="btn btn-line" onClick={() => workspace.go('brief')}>Back to brief</button>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[5fr_7fr]">
        <div className="recess space-y-4 p-5">
          <h2 ref={heading} tabIndex={-1} className="text-base">{blocking ? `${blocking} ${blocking === 1 ? 'thing blocks' : 'things block'} your price quote` : 'Nothing blocks your price quote'}</h2>
          <ul className="space-y-2">{open.map((d) => <Question key={d.id} decision={d} update={update} />)}</ul>
          {done.length > 0 && (
            <div>
              <h3 className="mb-2 mt-6 text-base">Answered</h3>
              <ul className="space-y-2">
                {done.map((d) => (
                  <li key={d.id} className="paper px-4 py-3">
                    <p className="soft">{d.question}</p>
                    <p className="font-semibold">{d.answer?.text}</p>
                    <div className="flex items-center justify-between gap-2">
                      <span className="soft text-[13px]">{d.answer?.evidence.length ? 'From the client' : 'Your note, not confirmed'}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {off.length > 0 && (
            <div>
              <h3 className="mb-2 mt-6 text-base">Not needed right now</h3>
              <ul className="space-y-2">{off.map((d) => <li key={d.id} className="paper soft px-4 py-3 line-through">{d.question}</li>)}</ul>
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-6">
          <Draft project={project} />
          <ReplyPanel workspace={workspace} />
        </div>
      </div>
    </main>
  );
}

function Question({ decision, update }: { decision: Decision; update: Workspace['update'] }) {
  const [text, setText] = useState('');
  const [label, cls] = IMPACT[decision.impact];
  const answer = (optionId: string | null, value: string) => update((at) => resolveDecision({ ...at, decisionId: decision.id, answer: { optionId, text: value.trim(), evidence: [] } }));
  return (
    <li className="paper p-4">
      <span className={`tag ${cls}`}>{label}</span>
      <p className="mt-1.5 font-semibold">{decision.question}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {decision.options.map((o) => <button type="button" key={o.id} className="btn btn-line btn-small" onClick={() => answer(o.id, o.label)}>{o.label}</button>)}
      </div>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) answer(null, text); }}>
        <label className="sr-only" htmlFor={`a-${decision.id}`}>Another answer for: {decision.question}</label>
        <input id={`a-${decision.id}`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Something else" className="field min-w-0 flex-1 px-3 py-1.5 text-sm" />
        <button className="btn btn-line btn-small" disabled={!text.trim()}>Save note</button>
      </form>
    </li>
  );
}

/** A ready-to-send message built from the questions the freelancer keeps ticked. Leave undecided ones ticked. */
function Draft({ project }: { project: ProjectState }) {
  const [skip, setSkip] = useState<string[]>([]);
  const out = compileArtifacts(project);
  const questions = out.ok ? out.value.questions : [];
  const intro = 'Hi, thanks for your message. Before I give you a price and timeline, could you confirm a few details?';
  const lines = questions.filter((q) => !skip.includes(q.decisionId)).map((q, i) => `${i + 1}. ${q.text}`);
  const message = `${intro}\n\n${lines.join('\n')}`;
  return (
    <section className="panel p-5" aria-labelledby="draft-title">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-3">
        <h2 id="draft-title" className="text-base">Client reply draft</h2>
        {lines.length > 0 && (
          // these open the user's own app with the text filled in; nothing is sent until they press send there
          <span className="flex flex-wrap gap-2">
            <a className="btn btn-line btn-small" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">WhatsApp</a>
            <a className="btn btn-line btn-small" href={`mailto:?subject=${encodeURIComponent('A few questions before I quote')}&body=${encodeURIComponent(message)}`}>Email</a>
            <CopyButton text={message} label="Copy questions" className="btn btn-ink btn-small" />
          </span>
        )}
      </div>
      {!out.ok ? <p role="alert" className="mt-3">{out.error.message}</p> : questions.length === 0 ? <p className="soft mt-3">No open questions left</p> : (
        <div className="recess mt-3 space-y-3 p-4">
          <p className="text-base">{intro}</p>
          <ul className="space-y-1.5">
            {questions.map((q) => (
              <li key={q.decisionId}>
                <label className={`flex min-h-11 cursor-pointer gap-2.5 ${skip.includes(q.decisionId) ? 'soft line-through' : ''}`}>
                  <input type="checkbox" className="mt-1 size-5 shrink-0 accent-[#18181b]" checked={!skip.includes(q.decisionId)} onChange={() => setSkip((s) => (s.includes(q.decisionId) ? s.filter((x) => x !== q.decisionId) : [...s, q.decisionId]))} />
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
