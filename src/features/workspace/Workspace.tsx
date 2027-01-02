'use client';

import Image from 'next/image';
import { useSyncExternalStore } from 'react';
import mark from '@/app/icon.jpg';
import { DashboardView } from './DashboardView';
import { Landing } from './Landing';
import { ProjectWorkspace } from './ProjectWorkspace';
import { useWorkspaceContext, WorkspaceProvider } from './WorkspaceContext';

const noopSubscribe = () => () => {};

/** The landing page, and behind it the tool: the client dashboard and its project workspaces. */
export function Workspace() {
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  // saved work is read from this browser, so nothing of the tool exists on the server
  if (!hydrated) return <div className="min-h-dvh" />;
  return (
    <WorkspaceProvider>
      <WorkspaceRouter />
    </WorkspaceProvider>
  );
}

function WorkspaceRouter() {
  const { screen, openNewAnalysisFromLanding, pasteFromLanding, openSampleFromLanding } = useWorkspaceContext();
  if (screen === 'landing') {
    return (
      <>
        <header className="topbar">
          <div className="mx-auto flex max-w-[80rem] items-center justify-between gap-3 px-6 py-4">
            <span className="flex min-h-11 items-center gap-2">
              <Image src={mark} alt="" width={32} height={32} className="rounded-md border border-[var(--line)]" />
              <span className="display text-base">BriefReady</span>
            </span>
            <nav aria-label="On this page" className="lp-nav">
              <a href="#f-stack-title">What you get</a>
              <a href="#f-loop-title">How it works</a>
              <a href="#o-faq-title">Questions</a>
            </nav>
            <button type="button" className="lp-cta" onClick={openNewAnalysisFromLanding}><i aria-hidden>↗</i><span>Open workspace</span></button>
          </div>
        </header>
        <Landing onPaste={pasteFromLanding} onExample={openSampleFromLanding} />
      </>
    );
  }
  return <div className="br-app">{screen === 'project' ? <ProjectWorkspace /> : <DashboardView />}</div>;
}
