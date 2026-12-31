'use client';
import { useEffect, useRef, useState } from 'react';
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
  const [focus, setFocus] = useState<Category | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => { setProject(load()); setReady(true); }, []);
  useEffect(() => { if (ready) setKept(save(project)); }, [project, ready]);

  const isExample = project?.sources[0]?.id === EXAMPLE_ID;

  function open(next: Project) {
    setProject(next); setTab('Points'); setActive(null); setFocus(null); setPending(null); setError(null);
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
    <header className="flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] bg-white/70 px-4">
      <div className="flex items-center gap-3">
        <p className="flex items-center gap-2 font-bold"><span className="size-2 rounded-full bg-[var(--accent)]" aria-hidden />BriefReady</p>
        {project && <span className="soft rounded-md bg-[var(--subtle)] px-2 py-1 text-xs capitalize">{project.type} project</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {project && (
          <>
            <button type="button" className="quiet" onClick={() => download(project)}>Save file</button>
            <button type="button" className="quiet" onClick={() => { if (window.confirm('Clear this project from this browser?')) { setProject(null); setPending(null); setText(''); setError(null); } }}>New message</button>
          </>
        )}
        <label className="quiet flex items-center focus-within:outline-2">
          Open file
          <input type="file" accept="application/json" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
        </label>
      </div>
    </header>
  );

  if (!ready) return <main>{header}</main>;

  if (!project && busy) {
    return (
      <>
        {header}
        <main className="grid items-start gap-4 p-4 lg:grid-cols-[45fr_55fr]">
          <section className="panel p-4">
            <h1 className="mb-3 font-bold">Client message</h1>
            <p className="whitespace-pre-wrap text-lg leading-9">{text}</p>
          </section>
          <section className="panel" aria-busy="true">
            <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2">
              <p role="status" className="flex items-center gap-2 font-semibold"><span className="size-2 rounded-full bg-[var(--accent)]" aria-hidden />Checking quotes…</p>
              <button type="button" className="btn btn-line btn-small" onClick={() => abort.current?.abort()}>Cancel</button>
            </div>
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="border-b border-[var(--line)] px-4 py-3 last:border-b-0" aria-hidden>
                <div className="flex gap-3"><span className="skeleton h-4 w-16" /><span className="skeleton h-4 flex-1" /><span className="skeleton h-4 w-24" /></div>
                <span className="skeleton mt-2 block h-3 w-1/2" />
              </div>
            ))}
          </section>
        </main>
      </>
    );
  }

  if (!project) {
    return (
      <>
        {header}
        <main className="mx-auto max-w-[44rem] px-4 py-10 sm:py-20">
          <form className="panel p-5 sm:p-7" onSubmit={(e) => { e.preventDefault(); analyse(); }}>
            <h1 className="display text-3xl">Turn a client message into a clear brief</h1>
            <p className="soft mt-2">Paste what your client wrote. BriefReady separates what their exact words confirm from what still blocks your price quote.</p>
            <label htmlFor="msg" className="sr-only">Paste your client’s message</label>
            <textarea id="msg" rows={8} value={text} maxLength={MAX_INPUT} onChange={(e) => setText(e.target.value)} placeholder="Paste your client’s message" className="field mt-4 w-full resize-y bg-[var(--subtle)] p-3 text-base" />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <fieldset className="flex gap-1 rounded-lg bg-[var(--subtle)] p-1">
                <legend className="sr-only">Kind of project</legend>
                {TYPES.map((t) => (
                  <label key={t.id} className={`quiet flex items-center px-3 has-[:focus-visible]:outline-2 ${type === t.id ? '!bg-white !text-[var(--ink)] shadow-sm' : ''}`}>
                    <input type="radio" name="type" className="sr-only" checked={type === t.id} onChange={() => setType(t.id)} />{t.label}
                  </label>
                ))}
              </fieldset>
              <span className="num soft text-xs">{text.length} / {MAX_INPUT}</span>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn btn-ink px-6">Analyse →</button>
              <button type="button" className="btn btn-line" onClick={openExample}>Try an example</button>
            </div>
            {error && <p role="alert" className="cat-missing mt-4 rounded-md bg-[var(--bg)] px-3 py-2 font-semibold text-[var(--fg)]">{error} <button type="button" className="underline" onClick={openExample}>Open the saved example instead</button></p>}
            <p className="soft mt-5 border-t border-[var(--line)] pt-4 text-xs">Your text is sent to Google’s Gemini, which may use free-tier text to improve its products. Remove names and private details first. The example uses no AI.</p>
          </form>
        </main>
      </>
    );
  }

  return (
    <>
      {header}
      <main className="px-4 pb-10">
        <h1 className="sr-only">Your project</h1>
        <div className="border-b border-[var(--line)] py-2"><Spectrum items={project.items} focus={focus} onFocus={(c) => { setFocus(c); setTab('Points'); }} /></div>
        {isExample && <p className="soft pt-3 text-xs">Example with a made-up client. No AI was used.</p>}
        {!kept && <p role="alert" className="pt-3 text-xs">This browser blocks storage, so your work will not be kept. Use “Save file”.</p>}
        <div className="mt-3 grid items-start gap-4 lg:grid-cols-[45fr_55fr]">
          <div className="min-w-0 space-y-4 lg:sticky lg:top-4">
            {project.sources.map((s) => <SourceSheet key={s.id} source={s} items={project.items} active={active} focus={focus} onPick={setActive} />)}
          </div>
          <div className="panel min-w-0 overflow-hidden">
            <div role="tablist" aria-label="Project views" className="flex flex-wrap gap-x-5 border-b border-[var(--line)] px-4">
              {TABS.map((t) => (
                <button key={t} role="tab" type="button" aria-selected={tab === t} className="tab" onClick={() => { setTab(t); setError(null); }}>
                  {t}
                  {t === 'Points' && <span className="num soft ml-1 text-xs">{project.items.length}</span>}
                  {t === 'Questions' && <span className="num ml-1 text-xs text-[var(--accent)]">{project.questions.filter((q) => q.status === 'open').length}</span>}
                </button>
              ))}
            </div>
            <div role="tabpanel">
              {error && <p role="alert" className="cat-missing m-4 rounded-md bg-[var(--bg)] px-3 py-2 font-semibold text-[var(--fg)]">{error}</p>}
              {tab === 'Points' && <Points items={project.items} active={active} focus={focus} onPick={setActive}
                onAccept={(id) => setProject(acceptItem(project, id))} onEdit={(id, t) => setProject(editItem(project, id, t))} onReject={(id) => setProject(rejectItem(project, id))} />}
              {tab === 'Questions' && <Questions project={project} onAnswer={(id, a) => setProject(answerQuestion(project, id, a, getChecklist(project.type)))} />}
              {tab === 'Brief' && <BriefView project={project} />}
              {tab === 'Client reply' && <ReplyPanel changes={pending?.changes ?? null} busy={busy} isExample={isExample} exampleReply={exampleReplyText} onRead={readReply}
                onDiscard={() => setPending(null)}
                onApply={(approved) => { if (pending) { setProject(withClientAnswers(applyChanges(project, pending.reply, approved, new Date().toISOString()), approved)); setPending(null); setTab('Questions'); } }} />}
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
