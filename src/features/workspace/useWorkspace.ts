'use client';
import { useRef, useState } from 'react';
import type { ZodType } from 'zod';
import { AnalyseResponseSchema, ReplyResponseSchema, type ApiErrorResponse, type ChangeProposal, type EngineResult, type ProjectState } from '@/lib/contracts';
import { applyProposal, buildProposalFromReply } from '@/lib/engine';
import { clients as savedClients, download, list, load, open as openSaved, parseProject, peek, remove, replace, save, setClient, startNew } from './persistence';
import { EXAMPLE_ID, exampleReplyDraft, exampleReplySource, exampleState } from './example';

export type View = 'home' | 'projects' | 'paste' | 'brief' | 'ask';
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
  const [projects, setProjects] = useState(() => (ready ? list() : []));
  const [clients, setClients] = useState(() => (ready ? savedClients() : {}));
  // the site always opens on the landing page; a saved project is one click away in the tabs
  const [view, setView] = useState<View>('home');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<ChangeProposal | null>(null);
  /** The builder's rewording of the brief, kept while the brief it was based on is unchanged. */
  const [wording, setWording] = useState<{ base: string; text: string } | null>(null);
  const abort = useRef<AbortController | null>(null);

  const isExample = project?.sources[0]?.id === EXAMPLE_ID;
  const go = (next: View) => { setView(next); setError(null); window.scrollTo(0, 0); };

  function show(next: ProjectState | null, saved: boolean) {
    setProject(next); setKept(saved); setProjects(list());
  }

  /** The message is at the top of the page. */
  function fail(message: string) {
    setError(message); window.scrollTo(0, 0);
  }

  /** Anything half done belongs to the project being left. */
  function leave() {
    abort.current?.abort(); setProposal(null); setWording(null);
  }

  /** A newly read message, a file or the example becomes the open project. */
  function open(next: ProjectState, saved: boolean) {
    show(next, saved); setProposal(null); setWording(null); go('brief');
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
    projects, clients,
    nameClient(id: string, name: string) {
      setClient(id, name); setClients(savedClients());
    },
    openExample() {
      leave();
      const fresh = exampleState();
      // work already done on the example is kept; deleting it under Projects starts it again
      const mine = openSaved(fresh.id);
      if (mine) open(mine, true); else open(fresh, save(fresh));
    },
    openProject(id: string) {
      leave();
      const next = openSaved(id);
      if (!next) return fail("That project couldn't be read.");
      show(next, true); go('brief');
    },
    removeProject(id: string) {
      remove(id); setProjects(list());
      if (project?.id === id) { leave(); setProject(null); }
    },
    startNew() {
      leave(); startNew(); setProject(null); go('paste');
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
      show(next, save(next)); setError(null);
    },
    analyse(text: string) {
      if (!text.trim()) return setError("Paste the client's message first.");
      void run(async (signal) => { const next = (await post('/api/analyse', { text }, AnalyseResponseSchema, signal)).project; open(next, save(next)); });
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
      if (result.ok) { show(result.value, save(result.value)); setProposal(null); setError(null); }
      else fail(result.error.message);
      return result.ok;
    },
    async importFile(file: File) {
      const next = parseProject(await file.text().catch(() => ''));
      if (!next) return setError("That file isn't a readable BriefReady project. Your current project is unchanged.");
      const mine = peek(next.id);
      if (mine && JSON.stringify(mine) !== JSON.stringify(next) && !window.confirm('This project is already saved here and differs from the file. Replace the saved copy with the file? Changes made since the file was saved will be lost.')) return;
      leave(); open(next, replace(next));
    },
    save: () => { if (project) download(project); },
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
