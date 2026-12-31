'use client';
import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Draft } from '@/components/Draft';
import { MAX_INPUT, type ApiError, type Project, type ProjectType, type ProposedChange, type Source, type AiChanges, type Category } from '@/lib/schema';
import { buildProject, acceptItem, editItem, rejectItem } from '@/lib/engine/state';
import { answerQuestion } from '@/lib/engine/rules';
import { applyChanges, checkChanges } from '@/lib/engine/diff';
import { getChecklist } from '@/lib/checklists';
import { load, save, download, parseProject } from '@/lib/storage';
import { exampleChanges, exampleProposal, exampleReplyText, exampleText, exampleType } from '@/lib/example';
import { SourceSheet } from '@/components/SourceSheet';
import { Spectrum } from '@/components/Spectrum';
import { Points } from '@/components/Points';
import { Questions } from '@/components/Questions';
import { BriefView } from '@/components/BriefView';
import { ReplyPanel } from '@/components/ReplyPanel';
import { Tag } from '@/components/ui';

const STEPS = [{ id: 'paste', label: '1. Paste message' }, { id: 'brief', label: '2. Quote-checked brief' }, { id: 'ask', label: '3. Follow-up questions' }] as const;
type View = 'home' | (typeof STEPS)[number]['id'];
const TYPES: { id: ProjectType; label: string }[] = [{ id: 'website', label: 'Website' }, { id: 'design', label: 'Design' }, { id: 'video', label: 'Video' }];
const EXAMPLE_ID = 'example-request';

/** A choice the client made in their reply switches related questions on or off. */
function withClientAnswers(project: Project, approved: ProposedChange[]): Project {
  const checklist = getChecklist(project.type);
  return approved.reduce((next, change) => {
    const question = next.questions.find((q) => q.decisionKey === change.after.decisionKey);
    return change.answer && question && change.after.category === 'confirmed' ? answerQuestion(next, question.id, change.answer, checklist) : next;
  }, project);
}

async function post<T>(url: string, body: unknown, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error((data as ApiError | null)?.error?.message ?? "The AI didn't answer. Try again.");
  return data as T;
}

export default function Home() {
  const [ready, setReady] = useState(false);
  const [project, setProject] = useState<Project | null>(null);
  const [kept, setKept] = useState(true);
  const [text, setText] = useState('');
  const [type, setType] = useState<ProjectType>('website');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>('home');
  const [tab, setTab] = useState<'Points' | 'Brief'>('Points');
  const [active, setActive] = useState<string | null>(null);
  const [pending, setPending] = useState<{ reply: Source; changes: ProposedChange[] } | null>(null);
  const [focus, setFocus] = useState<Category | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => { const saved = load(); setProject(saved); if (saved) setView('brief'); setReady(true); }, []);
  useEffect(() => { if (ready) setKept(save(project)); }, [project, ready]);

  const isExample = project?.sources[0]?.id === EXAMPLE_ID;

  function open(next: Project) {
    setProject(next); setView('brief'); setTab('Points'); setActive(null); setFocus(null); setPending(null); setError(null);
    window.scrollTo(0, 0);
  }

  function openExample() {
    open(buildProject({ type: exampleType, source: { id: EXAMPLE_ID, kind: 'request', text: exampleText, addedAt: new Date().toISOString() }, proposal: exampleProposal, checklist: getChecklist(exampleType) }));
  }

  async function run(work: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true); setError(null);
    try {
      await work(controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const analyse = () => {
    if (!text.trim()) return setError("Paste the client's message first.");
    void run(async (signal) => open((await post<{ project: Project }>('/api/analyse', { text, type }, signal)).project));
  };

  function readReply(reply: string) {
    if (!project) return;
    if (isExample) {
      const source: Source = { id: 'example-reply', kind: 'reply', text: exampleReplyText, addedAt: new Date().toISOString() };
      const changes: AiChanges['changes'] = exampleChanges.map(({ match, ...c }) => ({ ...c, itemId: match ? project.items.find((i) => i.text.startsWith(match))?.id : undefined }));
      return setPending({ reply: source, changes: checkChanges(project, source, { changes }) });
    }
    void run(async (signal) => setPending(await post('/api/reply', { project, reply }, signal)));
  }

  async function importFile(file: File) {
    const next = parseProject(await file.text());
    if (next) open(next);
    else setError("That file can't be opened as a BriefReady project.");
  }

  const go = (next: View) => { setView(next); setError(null); window.scrollTo(0, 0); };
  const openQuestions = project?.questions.filter((q) => q.status === 'open').length ?? 0;
  const demo = buildDemo();
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  const header = (
    <header className="border-b border-[var(--line)] bg-[var(--surface)]">
      <div className="mx-auto flex max-w-[80rem] flex-wrap items-center justify-between gap-3 px-6 py-4">
        <button type="button" onClick={() => go('home')} className="flex cursor-pointer items-center gap-2 text-left">
          <Image src="/briefready_mark.jpg" alt="" width={32} height={32} className="rounded-md border border-[var(--line)]" />
          <span className="display text-base">BriefReady</span>
          <span className="num soft hidden sm:inline">Proof before promise</span>
        </button>
        <nav aria-label="Workflow" className="segment">
          {STEPS.map((step) => (
            <button key={step.id} type="button" className="tab" aria-current={view === step.id ? 'step' : undefined} disabled={step.id !== 'paste' && !project} onClick={() => go(step.id)}>{step.label}</button>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-1">
          {project && (
            <>
              <button type="button" className="quiet" onClick={() => download(project)}>Save file</button>
              <button type="button" className="quiet" onClick={() => { if (window.confirm('Clear this project from this browser?')) { setProject(null); setPending(null); setText(''); go('paste'); } }}>New message</button>
            </>
          )}
          <label className="quiet flex items-center focus-within:outline-2">
            Open file
            <input type="file" accept="application/json" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
          </label>
        </div>
      </div>
    </header>
  );

  const errorBox = error && (
    <p role="alert" className="cat-missing rounded-md bg-[var(--bg)] px-4 py-2.5 font-semibold text-[var(--fg)]">
      {error} <button type="button" className="underline" onClick={openExample}>Open the saved example instead</button>
    </p>
  );
  const exampleNote = isExample && view !== 'home' && view !== 'paste' && <div><p className="cat-unclear tag">Saved example, made-up client, no AI used</p></div>;

  if (!ready) return <main>{header}</main>;

  return (
    <>
      {header}
      {view === 'home' && (
        <main>
          <section className="mx-auto grid max-w-[80rem] items-center gap-8 px-6 py-12 lg:grid-cols-[7fr_5fr]">
            <div className="space-y-6">
              <p className="num inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--container)] px-3 py-1"><span className="size-2 rounded-full bg-[#006d30]" aria-hidden />NO MATCHING QUOTE, NO “CONFIRMED”</p>
              <h1 className="text-[32px] font-bold leading-9 sm:text-[44px] sm:leading-[48px]">Proof before promise. Turn vague client messages into quote-checked briefs.</h1>
              <p className="soft max-w-[40rem] text-base">AI proposes brief points from a client’s message, and plain code checks that each supporting quote really appears in what they wrote. Built for freelancers, small agencies and student teams before they name a price.</p>
              <div className="flex flex-wrap gap-3">
                <button type="button" className="btn btn-ink px-6" onClick={() => go('paste')}>Paste client message</button>
                <button type="button" className="btn btn-line px-6" onClick={openExample}>Try the full example</button>
              </div>
            </div>
            <figure className="panel overflow-hidden">
              <Image src="/hero_proof_desk.jpg" alt="A printed project brief with lines highlighted in green and red" width={1376} height={768} priority className="h-64 w-full object-cover" />
              <figcaption className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] p-4">
                <span className="cat-confirmed tag">Confirmed</span><span className="cat-missing tag">No matching quote</span>
              </figcaption>
            </figure>
          </section>
          <section className="border-y border-[var(--line)] bg-[var(--low)] py-12">
            <div className="mx-auto max-w-[80rem] space-y-6 px-6">
              <div>
                <h2 className="text-[28px] leading-[34px]">See the quote check in action</h2>
                <p className="soft">A made-up message. Point at a highlighted phrase to find its brief point.</p>
              </div>
              <div className="grid items-start gap-6 lg:grid-cols-[5fr_7fr]">
                <SourceSheet source={demo.sources[0]!} items={demo.items} active={active} focus={null} onPick={setActive} />
                <div className="panel space-y-3 p-5">
                  <h2 className="border-b border-[var(--line)] pb-3 text-base">Proposed brief points</h2>
                  {demo.items.filter((i) => i.category !== 'missing').map((i) => (
                    <div key={i.id} className={`recess flex flex-wrap items-center gap-3 px-3 py-2 ${active === i.id ? '!border-[var(--ink)]' : ''}`}><Tag category={i.category} /><span className="font-semibold">{i.text}</span></div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </main>
      )}

      {view === 'paste' && (
        <main className="mx-auto max-w-[80rem] space-y-6 px-6 py-6">
          <div>
            <h1 className="text-[28px] leading-[34px]">Message-to-brief intake</h1>
            <p className="soft">Paste a client’s email, chat or enquiry. Every claim without a matching quote is flagged.</p>
          </div>
          {errorBox}
          <div className="grid items-start gap-6 lg:grid-cols-[7fr_5fr]">
            <form className="panel space-y-4 p-6" onSubmit={(e) => { e.preventDefault(); analyse(); }}>
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="msg" className="display text-base">Client message</label>
                <span className="num soft">{text.length} / {MAX_INPUT} chars · {words} words</span>
              </div>
              <textarea id="msg" rows={10} value={text} maxLength={MAX_INPUT} readOnly={busy} onChange={(e) => setText(e.target.value)} placeholder="Paste the client’s email, DM or project enquiry here…" className="field w-full resize-y p-4 text-base" />
              <div className="flex flex-wrap items-center gap-3">
                <label htmlFor="type" className="num soft">Project discipline</label>
                <select id="type" value={type} disabled={busy} onChange={(e) => setType(e.target.value as ProjectType)} className="field px-3 py-2">
                  {TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-3">
                <p className="soft max-w-md text-[13px]">Your text is sent to Google’s Gemini, which may use free-tier text to improve its products. Remove names and private details first.</p>
                <span className="flex gap-2">
                  <button type="button" className="btn btn-line" onClick={openExample} disabled={busy}>Load sample</button>
                  {busy && <button type="button" className="btn btn-line" onClick={() => abort.current?.abort()}>Cancel</button>}
                  <button className="btn btn-ink px-6" disabled={busy}>{busy ? 'Checking quotes…' : 'Extract & check quotes'}</button>
                </span>
              </div>
            </form>
            <aside className="recess space-y-2 p-5" aria-busy={busy}>
              <h2 className="border-b border-[var(--line)] pb-3 text-base">What gets checked</h2>
              <p className="soft text-[13px]">{busy ? 'Reading your message…' : 'After analysis, anything on this list that your client did not settle becomes a question.'}</p>
              {getChecklist(type).decisions.filter((d) => d.active).slice(0, 6).map((d) => (
                <div key={d.key} className="panel flex items-center justify-between gap-3 px-3 py-2.5">
                  <span className="font-semibold">{d.label}</span>
                  {busy ? <span className="skeleton h-4 w-20" /> : <span className="num soft">not checked yet</span>}
                </div>
              ))}
            </aside>
          </div>
        </main>
      )}

      {view === 'brief' && project && (
        <main className="mx-auto max-w-[80rem] space-y-6 px-6 py-6">
          <h1 className="sr-only">Quote-checked project brief</h1>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p aria-hidden className="display text-[28px] leading-[34px]">Quote-checked project brief</p>
              <p className="soft">Only points with a matching quote from the client earn Confirmed.</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div role="tablist" aria-label="Brief view" className="segment">
                {(['Points', 'Brief'] as const).map((t) => <button key={t} role="tab" type="button" aria-selected={tab === t} className="tab" onClick={() => setTab(t)}>{t}</button>)}
              </div>
              <button type="button" className="btn btn-ink" onClick={() => go('ask')}>Draft questions ({openQuestions})</button>
            </div>
          </div>
          {exampleNote}
          {!kept && <p role="alert">This browser blocks storage, so your work will not be kept. Use “Save file”.</p>}
          {tab === 'Points' && <Spectrum items={project.items} focus={focus} onFocus={setFocus} />}
          <div className="grid items-start gap-6 lg:grid-cols-[5fr_7fr]">
            <div className="min-w-0 space-y-4 lg:sticky lg:top-6">
              {project.sources.map((s) => <SourceSheet key={s.id} source={s} items={project.items} active={active} focus={focus} onPick={setActive} />)}
            </div>
            <div className="min-w-0">
              {tab === 'Points'
                ? <Points items={project.items} active={active} focus={focus} onPick={setActive}
                    onAccept={(id) => setProject(acceptItem(project, id))} onEdit={(id, t) => setProject(editItem(project, id, t))} onReject={(id) => setProject(rejectItem(project, id))} />
                : <BriefView project={project} />}
            </div>
          </div>
        </main>
      )}

      {view === 'ask' && project && (
        <main className="mx-auto max-w-[80rem] space-y-6 px-6 py-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-[28px] leading-[34px]">What to ask before naming a price</h1>
              <p className="soft">Answer what you already know, then send the rest to your client.</p>
            </div>
            <button type="button" className="btn btn-line" onClick={() => go('brief')}>Back to brief</button>
          </div>
          {exampleNote}
          {errorBox}
          <div className="grid items-start gap-6 lg:grid-cols-[5fr_7fr]">
            <Questions project={project} onAnswer={(id, a) => setProject(answerQuestion(project, id, a, getChecklist(project.type)))} />
            <div className="min-w-0 space-y-6">
              <Draft project={project} />
              <ReplyPanel changes={pending?.changes ?? null} busy={busy} isExample={isExample} exampleReply={exampleReplyText} onRead={readReply}
                onDiscard={() => setPending(null)}
                onApply={(approved) => { if (pending) { setProject(withClientAnswers(applyChanges(project, pending.reply, approved, new Date().toISOString()), approved)); setPending(null); } }} />
            </div>
          </div>
        </main>
      )}

      <footer className="mt-12 border-t border-[var(--line)] bg-[var(--surface)]">
        <p className="soft mx-auto max-w-[80rem] px-6 py-5 text-[13px]"><span className="display mr-2 text-base text-[var(--ink)]">BriefReady</span>Proof before promise. A brief is a working draft, not proof that your client agrees.</p>
      </footer>
    </>
  );
}

/** The made-up sample, run through the real quote check. */
function buildDemo(): Project {
  return buildProject({ type: exampleType, source: { id: EXAMPLE_ID, kind: 'request', text: exampleText, addedAt: '2026-12-31T00:00:00.000Z' }, proposal: exampleProposal, checklist: getChecklist(exampleType) });
}
