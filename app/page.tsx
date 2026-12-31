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
    <header className="mx-auto flex max-w-[72rem] flex-wrap items-center justify-between gap-4 px-6 py-5">
      <p className="voice text-lg font-medium">BriefReady</p>
      <div className="flex flex-wrap items-center gap-5">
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

  if (!project) {
    return (
      <>
        {header}
        <main className="mx-auto max-w-[40rem] px-6 pb-16 pt-12 sm:pt-20">
          <h1 className="voice text-[1.75rem] leading-snug sm:text-[2.25rem]">What did your client actually agree to?</h1>
          <form className="mt-10" onSubmit={(e) => { e.preventDefault(); analyse(); }}>
            <label htmlFor="msg" className="mb-2 block text-sm soft">Paste their message</label>
            <textarea id="msg" rows={6} value={text} maxLength={MAX_INPUT} readOnly={busy} onChange={(e) => setText(e.target.value)} placeholder="Hi, I need a website for my shop. Make it modern…"
              className="voice ruled block w-full resize-none bg-transparent text-xl outline-none focus-visible:outline-none" />
            <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
              <fieldset className="flex gap-5" disabled={busy}>
                <legend className="sr-only">Kind of project</legend>
                {TYPES.map((t) => (
                  <label key={t.id} className={`tab has-[:focus-visible]:outline-2 ${type === t.id ? '!border-[var(--sumi)] !text-[var(--sumi)]' : ''}`}>
                    <input type="radio" name="type" className="sr-only" checked={type === t.id} onChange={() => setType(t.id)} />{t.label}
                  </label>
                ))}
              </fieldset>
              <span className="flex items-center gap-4">
                {busy && <button type="button" className="quiet" onClick={() => abort.current?.abort()}>Cancel</button>}
                <button className="btn btn-ink px-6" disabled={busy}>{busy ? 'Checking quotes' : 'Analyse'}</button>
              </span>
            </div>
            {error && (
              <p role="alert" className="mt-6 border-t border-[var(--sumi)] pt-3">
                {error} <button type="button" className="underline underline-offset-4" onClick={openExample}>Open the saved example instead</button>
              </p>
            )}
          </form>
          <div className="mt-16 border-t border-[var(--rule)] pt-6">
            <p className="voice text-lg leading-[2.6]">
              <span className="said">Hi, </span>
              <span className="phrase cat-confirmed">I need a website</span><span className="said">. </span>
              <span className="phrase cat-unclear">Make it modern</span><span className="said">. </span>
              <span className="phrase cat-excluded">No payments for now</span><span className="said">.</span>
            </p>
            <p className="mt-1 text-sm soft">Underlined is agreed, dotted is unclear, struck out is excluded</p>
            <button type="button" className="quiet mt-4 underline underline-offset-4" onClick={openExample} disabled={busy}>See a full example</button>
          </div>
          <p className="mt-12 text-xs soft">Your text is sent to Google’s Gemini, which may use free-tier text to improve its products. Remove names and private details first. The example uses no AI.</p>
        </main>
      </>
    );
  }

  return (
    <>
      {header}
      <main className="mx-auto max-w-[72rem] px-6 pb-24 pt-4">
        <h1 className="sr-only">Your project</h1>
        {isExample && <p className="mb-6 text-sm soft">Example with a made-up client. No AI was used.</p>}
        {!kept && <p role="alert" className="mb-4 text-sm">This browser blocks storage, so your work will not be kept. Use “Save file”.</p>}
        <div className="grid items-start gap-12 lg:grid-cols-[2fr_3fr] lg:gap-16">
          <div className="space-y-10 lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto">
            {project.sources.map((s) => <SourceSheet key={s.id} source={s} items={project.items} active={active} focus={focus} onPick={setActive} />)}
          </div>
          <div className="min-w-0">
            <div role="tablist" aria-label="Project views" className="flex flex-wrap gap-x-6 border-b border-[var(--rule)]">
              {TABS.map((t) => <button key={t} role="tab" type="button" aria-selected={tab === t} className="tab -mb-px" onClick={() => { setTab(t); setError(null); }}>{t}</button>)}
            </div>
            <div role="tabpanel" className="pt-5">
              {error && <p role="alert" className="mb-4 border-y border-[var(--sumi)] py-2">{error}</p>}
              {tab === 'Points' && (
                <>
                  <div className="mb-4"><Spectrum items={project.items} focus={focus} onFocus={setFocus} /></div>
                  <Points items={project.items} active={active} focus={focus} onPick={setActive}
                    onAccept={(id) => setProject(acceptItem(project, id))} onEdit={(id, t) => setProject(editItem(project, id, t))} onReject={(id) => setProject(rejectItem(project, id))} />
                </>
              )}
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
