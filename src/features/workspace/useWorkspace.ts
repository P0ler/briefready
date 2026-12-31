'use client';
import { useEffect, useRef, useState } from 'react';
import { AnalyseResponse, ApiError, ReplyResponse, type ChangeProposal, type ProjectState } from '@/lib/contracts';
import { applyProposal, buildProposal } from '@/lib/engine';
import { download, load, parseProject, save } from '@/lib/storage';
import { EXAMPLE_ID, exampleReplyDraft, exampleReplySource, exampleState } from './example';

export type View = 'home' | 'paste' | 'brief' | 'ask';

/** Sends JSON and checks the answer against the shared contract. */
async function post<T>(url: string, body: unknown, shape: { safeParse(v: unknown): { success: boolean; data?: T } }, signal: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error("Couldn't reach the server. Check your connection and try again.");
  }
  const json: unknown = await res.json().catch(() => null);
  const parsed = shape.safeParse(json);
  if (res.ok && parsed.success) return parsed.data as T;
  throw new Error(ApiError.safeParse(json).data?.error.message ?? "The AI didn't answer. Try again.");
}

export function useWorkspace() {
  const [ready, setReady] = useState(false);
  const [project, setProject] = useState<ProjectState | null>(null);
  const [kept, setKept] = useState(true);
  const [view, setView] = useState<View>('home');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<ChangeProposal | null>(null);
  /** The builder's rewording of the brief, kept while the brief it was based on is unchanged. */
  const [wording, setWording] = useState<{ base: string; text: string } | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => { const saved = load(); setProject(saved); if (saved) setView('brief'); setReady(true); }, []);
  useEffect(() => { if (ready) setKept(save(project)); }, [project, ready]);

  const isExample = project?.sources[0]?.id === EXAMPLE_ID;
  const go = (next: View) => { setView(next); setError(null); window.scrollTo(0, 0); };

  function open(next: ProjectState) {
    setProject(next); setProposal(null); go('brief');
  }

  async function run(work: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true); setError(null);
    try {
      await work(controller.signal);
    } catch (e) {
      setError(controller.signal.aborted ? 'Request cancelled. Your text is still here.' : e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return {
    ready, project, kept, view, busy, error, proposal, isExample, go, wording, setWording,
    openExample: () => {
      if (project && !isExample && !window.confirm('Replace your current project with the example? Use “Save file” first to keep it.')) return;
      open(exampleState());
    },
    cancel: () => abort.current?.abort(),
    update: (change: (state: ProjectState, now: string) => ProjectState) => setProject((p) => (p ? change(p, new Date().toISOString()) : p)),
    analyse(text: string) {
      if (!text.trim()) return setError("Paste the client's message first.");
      void run(async (signal) => open((await post('/api/analyse', { text }, AnalyseResponse, signal)).data.project));
    },
    readReply(reply: string) {
      if (!project) return;
      if (isExample) return setProposal(buildProposal(project, exampleReplyDraft(project), exampleReplySource(new Date().toISOString())));
      void run(async (signal) => setProposal((await post('/api/reply', { project, reply }, ReplyResponse, signal)).data.proposal));
    },
    discard: () => setProposal(null),
    apply(approved: ChangeProposal) {
      if (!project) return;
      const result = applyProposal(project, approved, new Date().toISOString());
      if (result.ok) setProject(result.value);
      else setError(result.error);
      setProposal(null);
      return result.ok;
    },
    async importFile(file: File) {
      const next = parseProject(await file.text().catch(() => ''));
      if (next) open(next);
      else setError("That file isn't a readable BriefReady project. Your current project is unchanged.");
    },
    save: () => { if (project) download(project); },
    clear: () => { setProject(null); setProposal(null); go('paste'); },
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
