'use client';

import { useSyncExternalStore } from 'react';
import { DashboardView } from './DashboardView';
import { ProjectWorkspace } from './ProjectWorkspace';
import { useWorkspaceContext, WorkspaceProvider } from './WorkspaceContext';

const noopSubscribe = () => () => {};

/**
 * Root BriefReady application mounted on `/`.
 * Opens directly into the client dashboard while Sukrit's landing page is integrated separately.
 */
export function Workspace() {
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  );

  return (
    <div className="br-app">
      {hydrated ? (
        <WorkspaceProvider>
          <WorkspaceRouter />
        </WorkspaceProvider>
      ) : (
        <div className="flex min-h-dvh items-center justify-center bg-[#FAF9FE] text-sm text-[#43474F]">
          Loading BriefReady…
        </div>
      )}
    </div>
  );
}

function WorkspaceRouter() {
  const { screen } = useWorkspaceContext();
  if (screen === 'project') return <ProjectWorkspace />;
  return <DashboardView />;
}
