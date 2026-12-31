'use client';
import Image from 'next/image';
import { useSyncExternalStore } from 'react';
import mark from '@/app/icon.jpg';
import { BriefView } from './BriefView';
import { Landing } from './Landing';
import { PasteView } from './PasteView';
import { ProjectsView } from './ProjectsView';
import { QuestionsView } from './QuestionsView';
import { useWorkspace, type View } from './useWorkspace';

// The short label is for narrow screens.
const STEPS: { id: View; label: string; short: string }[] = [
  { id: 'paste', label: '1. Paste message', short: '1. Paste' },
  { id: 'brief', label: '2. Quote-checked brief', short: '2. Brief' },
  { id: 'ask', label: '3. Follow-up questions', short: '3. Questions' },
];

const never = () => () => {};

/** The saved project is only readable in the browser, so the screen restarts once after hydration. */
export function Workspace() {
  const ready = useSyncExternalStore(never, () => true, () => false);
  return <Screens key={String(ready)} ready={ready} />;
}

function Screens({ ready }: { ready: boolean }) {
  const w = useWorkspace(ready);
  const { project, view } = w;
  return (
    <>
      <header className="topbar">
        <div className="mx-auto flex max-w-[80rem] flex-wrap items-center justify-between gap-3 px-6 py-4">
          <button type="button" aria-label="BriefReady" onClick={() => w.go('home')} className="flex min-h-11 cursor-pointer items-center gap-2 text-left">
            <Image src={mark} alt="" width={32} height={32} className="rounded-md border border-[var(--line)]" />
            <span className="display text-base">BriefReady</span>
          </button>
          <nav aria-label="Workflow" className="segment">
            {STEPS.map((step) => (
              <button key={step.id} type="button" className="tab" aria-current={view === step.id ? 'step' : undefined} disabled={step.id !== 'paste' && !project} onClick={() => w.go(step.id)}><span className="sm:hidden">{step.short}</span><span className="hidden sm:inline">{step.label}</span></button>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" className="quiet" aria-current={view === 'projects' ? 'page' : undefined} onClick={() => w.go('projects')}>Projects{w.projects.length > 0 && ` (${w.projects.length})`}</button>
            {project && (
              <>
                <button type="button" className="quiet" onClick={w.save}>Save file</button>
                <button type="button" className="quiet" onClick={w.startNew}>New project</button>
              </>
            )}
            <label className="file-picker quiet flex items-center">
              Open file
              <input type="file" accept="application/json" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void w.importFile(f); e.target.value = ''; }} />
            </label>
          </div>
        </div>
      </header>

      {ready && (
        <>
          <div className="mx-auto max-w-[80rem] space-y-3 px-6 pt-4 empty:hidden">
            {w.error && (
              <p role="alert" className="cat-missing rounded-md bg-[var(--bg)] px-4 py-3 font-semibold text-[var(--fg)]">
                {w.error}
                {view === 'paste' && <> <button type="button" className="underline" onClick={w.openExample}>Open the saved example instead</button></>}
              </p>
            )}
            {project && !w.kept && <p role="status" className="cat-unclear rounded-md bg-[var(--bg)] px-4 py-3 font-semibold text-[var(--fg)]">This browser could not save the project. Use “Save file” to keep a copy.</p>}
            {w.isExample && (view === 'brief' || view === 'ask') && <p className="cat-unclear tag">Saved example, made-up client, no AI used</p>}
          </div>
          {view === 'home' && <Landing onPaste={() => w.go('paste')} onExample={w.openExample} />}
          {view === 'projects' && <ProjectsView workspace={w} />}
          {view === 'paste' && <PasteView busy={w.busy} onAnalyse={w.analyse} onCancel={w.cancel} onExample={w.openExample} />}
          {view === 'brief' && project && <BriefView key={project.id} project={project} update={w.update} onAsk={() => w.go('ask')} wording={w.wording} onWording={w.setWording} />}
          {view === 'ask' && project && <QuestionsView project={project} workspace={w} />}
        </>
      )}

      <footer className="border-t border-[var(--line)] bg-[var(--surface)]">
        <p className="soft mx-auto max-w-[80rem] px-6 py-5 text-[13px]"><span className="display mr-2 text-base text-[var(--ink)]">BriefReady</span>A brief is a working draft, not proof that your client agrees</p>
      </footer>
    </>
  );
}
