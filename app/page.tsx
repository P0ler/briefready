'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Download, Upload, RotateCcw } from 'lucide-react';
import { MAX_INPUT, type ApiError, type Project, type ProjectType, type ProposedChange, type Source, type AiChanges } from '@/lib/schema';
import { buildProject, acceptItem, editItem, rejectItem } from '@/lib/engine/state';
import { answerQuestion } from '@/lib/engine/rules';
import { applyChanges, checkChanges } from '@/lib/engine/diff';
import { getChecklist } from '@/lib/checklists';
import { load, save, download, parseProject } from '@/lib/storage';
import { exampleChanges, exampleProposal, exampleReplyText, exampleText, exampleType } from '@/lib/example';
import { SourceSheet } from '@/components/SourceSheet';
import { Threads } from '@/components/Threads';
import { Points } from '@/components/Points';
import { Questions } from '@/components/Questions';
import { BriefView } from '@/components/BriefView';
import { ReplyPanel } from '@/components/ReplyPanel';

const TABS = ['Points', 'Questions', 'Brief', 'Client reply'] as const;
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
  const [tab, setTab] = useState<(typeof TABS)[number]>('Points');
  const [active, setActive] = useState<string | null>(null);
  const [pending, setPending] = useState<{ reply: Source; changes: ProposedChange[] } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => { setProject(load()); setReady(true); }, []);
  useEffect(() => { if (ready) setKept(save(project)); }, [project, ready]);

  const isExample = project?.sources[0]?.id === EXAMPLE_ID;

  function open(next: Project) {
    setProject(next); setTab('Points'); setActive(null); setPending(null); setError(null);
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

  const header = (
    <header className="mx-auto flex max-w-[86rem] flex-wrap items-center justify-between gap-3 px-5 py-5 sm:px-8">
      <p className="font-[family-name:var(--font-display)] text-2xl font-extrabold tracking-tight">
        Brief<span className="ml-0.5 rounded-[3px] bg-[var(--confirmed)] px-1.5 text-[var(--ink)]">Ready</span>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {project && (
          <>
            <button type="button" className="btn btn-line btn-small" onClick={() => download(project)}><Download size={15} aria-hidden /> Save file</button>
            <button type="button" className="btn btn-line btn-small" onClick={() => { if (window.confirm('Clear this project from this browser?')) { setProject(null); setPending(null); setText(''); setError(null); } }}><RotateCcw size={15} aria-hidden /> New message</button>
          </>
        )}
        <label className="btn btn-line btn-small focus-within:outline-3 focus-within:outline-[var(--confirmed)]">
          <Upload size={15} aria-hidden /> Open file
          <input type="file" accept="application/json" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
        </label>
      </div>
    </header>
  );

  if (!ready) return <main>{header}</main>;

  if (!project) {
    return (
      <>
        {header}
        <main className="mx-auto grid max-w-[86rem] items-start gap-10 px-5 pb-20 pt-6 sm:px-8 lg:grid-cols-[1fr_1.1fr] lg:gap-16 lg:pt-14">
          <div>
            <h1 className="text-[clamp(2.6rem,6.2vw,5.4rem)] font-extrabold leading-[0.96]">
              What did your client actually ask for?
            </h1>
            <p className="mt-6 max-w-[34rem] text-lg text-[var(--on-desk-soft)]">
              Paste their message. See what is agreed, what is vague and what nobody has decided yet, each with their own words as proof.
            </p>
            <ul className="mt-8 flex flex-wrap gap-2">
              <li className="tag cat-confirmed">Confirmed</li><li className="tag cat-unclear">Unclear</li><li className="tag cat-missing">Missing</li><li className="tag cat-excluded">Excluded</li><li className="tag cat-suggested">Suggested</li>
            </ul>
          </div>
          <form className="paper p-5 sm:p-8" onSubmit={(e) => { e.preventDefault(); analyse(); }}>
            <label htmlFor="msg" className="mb-3 block text-sm font-semibold soft">Your client’s message</label>
            <textarea id="msg" rows={8} value={text} maxLength={MAX_INPUT} readOnly={busy} onChange={(e) => setText(e.target.value)}
              placeholder="Hi, I need a website for my shop. Make it modern. Need it soon…"
              className="voice w-full resize-y border-0 bg-transparent text-[1.5rem] leading-[1.6] outline-none placeholder:text-[oklch(0.56_0.04_268)] focus-visible:outline-3" />
            <p className="soft text-right text-sm tabular-nums">{text.length} / {MAX_INPUT}</p>
            <fieldset className="mt-3 flex flex-wrap items-center gap-2" disabled={busy}>
              <legend className="sr-only">Kind of project</legend>
              {TYPES.map((t) => (
                <label key={t.id} className={`btn btn-small has-[:focus-visible]:outline-3 ${type === t.id ? 'btn-ink' : 'btn-line soft'}`}>
                  <input type="radio" name="type" className="sr-only" checked={type === t.id} onChange={() => setType(t.id)} />{t.label}
                </label>
              ))}
            </fieldset>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button className="btn btn-go grow !min-h-[3.2rem] text-lg sm:grow-0 sm:px-8" disabled={busy}>
                {busy ? 'Reading and checking quotes…' : <>Analyse <ArrowRight size={19} aria-hidden /></>}
              </button>
              {busy
                ? <button type="button" className="btn btn-small soft underline" onClick={() => abort.current?.abort()}>Cancel</button>
                : <button type="button" className="btn btn-small soft underline" onClick={openExample}>See a saved example</button>}
            </div>
            {error && (
              <div role="alert" className="mt-4 rounded-[4px] bg-[var(--missing)] px-4 py-3 font-semibold">
                {error} <button type="button" className="underline" onClick={openExample}>Open the saved example instead.</button>
              </div>
            )}
            <p className="soft mt-4 text-sm">Your text is sent to an external AI provider. Remove names and phone numbers first. The saved example uses no AI.</p>
          </form>
        </main>
      </>
    );
  }

  return (
    <>
      {header}
      <main className="mx-auto max-w-[86rem] px-5 pb-24 sm:px-8">
        <h1 className="sr-only">Your project</h1>
        {isExample && <p className="mb-4 inline-block rounded-[3px] bg-[var(--unclear)] px-3 py-1.5 text-sm font-semibold text-[var(--ink)]">Saved example with a made-up client. No AI was used.</p>}
        {!kept && <p role="alert" className="mb-4 text-sm">This browser blocks storage, so your work will not be kept. Use “Save file”.</p>}
        <div ref={box} className="relative grid items-start gap-8 lg:grid-cols-[1fr_1fr] lg:gap-24">
          <div className="space-y-5 lg:sticky lg:top-5 lg:max-h-[calc(100dvh-2.5rem)] lg:overflow-y-auto">
            {project.sources.map((s) => <SourceSheet key={s.id} source={s} items={project.items} active={active} onPick={setActive} />)}
          </div>
          <div>
            <div role="tablist" aria-label="Project views" className="mb-6 flex gap-6 overflow-x-auto border-b border-[var(--desk-line)]">
              {TABS.map((t) => <button key={t} role="tab" type="button" aria-selected={tab === t} className="tab" onClick={() => { setTab(t); setError(null); }}>{t}</button>)}
            </div>
            {error && <p role="alert" className="mb-4 rounded-[4px] bg-[var(--missing)] px-4 py-3 font-semibold text-[var(--ink)]">{error}</p>}
            <div role="tabpanel">
              {tab === 'Points' && <Points items={project.items} active={active} onPick={setActive}
                onAccept={(id) => setProject(acceptItem(project, id))} onEdit={(id, t) => setProject(editItem(project, id, t))} onReject={(id) => setProject(rejectItem(project, id))} />}
              {tab === 'Questions' && <Questions project={project} onAnswer={(id, a) => setProject(answerQuestion(project, id, a, getChecklist(project.type)))} />}
              {tab === 'Brief' && <BriefView project={project} />}
              {tab === 'Client reply' && <ReplyPanel changes={pending?.changes ?? null} busy={busy} isExample={isExample} exampleReply={exampleReplyText} onRead={readReply}
                onDiscard={() => setPending(null)}
                onApply={(approved) => { if (pending) { setProject(withClientAnswers(applyChanges(project, pending.reply, approved, new Date().toISOString()), approved)); setPending(null); setTab('Questions'); } }} />}
            </div>
          </div>
          <Threads box={box} active={tab === 'Points' ? active : null} version={project} />
        </div>
      </main>
    </>
  );
}
