'use client';
import { useRef, useState } from 'react';
import type { ZodType } from 'zod';
import { AnalyseResponseSchema, ReplyResponseSchema, type ApiErrorResponse, type ChangeProposal, type EngineResult, type ProjectState } from '@/lib/contracts';
import { applyProposal, buildProposalFromReply } from '@/lib/engine';
import { download, load, parseProject, save } from '@/lib/storage';
import { EXAMPLE_ID, exampleReplyDraft, exampleReplySource, exampleState } from './example';

export type View = 'home' | 'paste' | 'brief' | 'ask';
/** One engine command, given the current project and a new revision to record it under. */
export type Change = (at: { project: ProjectState; now: string; revisionId: string }) => EngineResult<ProjectState>;

const stamp = () => ({ now: new Date().toISOString(), revisionId: crypto.randomUUID() });

/** Sends JSON and checks the answer against the shared contract. */
async function post<T>(url: string, body: unknown, shape: ZodType<{ success: true; data: T } | ApiErrorResponse>, signal: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error("Couldn't reach the server. Check your connection and try again.");
  }
  const answer = shape.safeParse(await res.json().catch(() => null)).data;
  if (answer?.success) return answer.data;
  throw new Error(answer?.error.message ?? "The AI didn't answer. Try again.");
}

export function useWorkspace(ready: boolean) {
  const [project, setProject] = useState(() => (ready ? load() : null));
  const [kept, setKept] = useState(true);
  const [view, setView] = useState<View>(project ? 'brief' : 'home');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<ChangeProposal | null>(null);
  /** The builder's rewording of the brief, kept while the brief it was based on is unchanged. */
  const [wording, setWording] = useState<{ base: string; text: string } | null>(null);
  const abort = useRef<AbortController | null>(null);

  const isExample = project?.sources[0]?.id === EXAMPLE_ID;
  const go = (next: View) => { setView(next); setError(null); window.scrollTo(0, 0); };

  function store(next: ProjectState | null) {
    setProject(next); setKept(save(next));
  }

  /** The message is at the top of the page. */
  function fail(message: string) {
    setError(message); window.scrollTo(0, 0);
  }

  function open(next: ProjectState) {
    store(next); setProposal(null); go('brief');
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
    project, kept, view, busy, error, proposal, isExample, go, wording, setWording,
    openExample: () => {
      if (project && !isExample && !window.confirm('Replace your current project with the example? Use “Save file” first to keep it.')) return;
      open(exampleState());
    },
    cancel: () => abort.current?.abort(),
    /** Runs the changes in order and keeps them only if every one is allowed. */
    update(...changes: Change[]) {
      if (!project) return;
      let next = project;
      for (const change of changes) {
        const result = change({ project: next, ...stamp() });
        if (!result.ok) return fail(result.error.message);
        next = result.value;
      }
      store(next); setError(null);
    },
    analyse(text: string) {
      if (!text.trim()) return setError("Paste the client's message first.");
      void run(async (signal) => open((await post('/api/analyse', { text }, AnalyseResponseSchema, signal)).project));
    },
    readReply(reply: string) {
      if (!project) return;
      if (isExample) {
        const { now, revisionId: proposalId } = stamp();
        const built = buildProposalFromReply({ project, source: exampleReplySource(now), replyDraft: exampleReplyDraft(project), proposalId });
        return built.ok ? setProposal(built.value) : fail(built.error.message);
      }
      void run(async (signal) => setProposal((await post('/api/reply', { project, reply }, ReplyResponseSchema, signal)).proposal));
    },
    discard: () => setProposal(null),
    apply(approved: ChangeProposal) {
      if (!project) return;
      const result = applyProposal({ project, proposal: approved, ...stamp() });
      if (result.ok) { store(result.value); setProposal(null); setError(null); }
      else fail(result.error.message);
      return result.ok;
    },
    async importFile(file: File) {
      const next = parseProject(await file.text().catch(() => ''));
      if (next) open(next);
      else setError("That file isn't a readable BriefReady project. Your current project is unchanged.");
    },
    save: () => { if (project) download(project); },
    clear: () => { store(null); setProposal(null); go('paste'); },
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
