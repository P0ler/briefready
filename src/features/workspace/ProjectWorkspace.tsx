'use client';

import { ArrowLeftIcon, DownloadIcon, HomeIcon } from './icons';
import { ClientQuestionsSection } from './ClientQuestionsSection';
import { DeliverablesChecklistSection } from './DeliverablesChecklistSection';
import { EditableBriefSection } from './EditableBriefSection';
import {
  ReadinessSection,
  RequirementHistorySection,
} from './ReadinessHistorySection';
import { RequestInputSection } from './RequestInputSection';
import { RequirementAnalysisSection } from './RequirementAnalysisSection';
import { FOLDER_COLORS, type WorkspaceSection } from './types';
import { useWorkspaceContext } from './WorkspaceContext';

const WORKSPACE_TABS: {
  id: WorkspaceSection;
  label: string;
  requiresProject: boolean;
}[] = [
  { id: 'input', label: 'Client Request', requiresProject: false },
  { id: 'analysis', label: 'Requirement Analysis', requiresProject: true },
  { id: 'questions', label: 'Client Questions', requiresProject: true },
  { id: 'checklist', label: 'Checklist', requiresProject: true },
  { id: 'brief', label: 'Project Brief', requiresProject: true },
  { id: 'readiness', label: 'Readiness', requiresProject: true },
  { id: 'history', label: 'History', requiresProject: true },
];

export function ProjectWorkspace() {
  const {
    setScreen,
    section,
    setSection,
    activeMeta,
    activeProject,
    activeClient,
    warnings,
    dismissWarnings,
    storageSaved,
    exportActiveProject,
  } = useWorkspaceContext();

  if (!activeMeta) {
    return null;
  }

  const folderSwatch = FOLDER_COLORS[activeMeta.color];

  return (
    <div className="br-fade-in flex min-h-dvh flex-col bg-[#FAF9FE] text-[#1A1B1F]">
      {/* Sticky Workspace Header */}
      <header className="sticky top-0 z-30 border-b border-[#DDD9CE] bg-[#FAF9FE]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[86rem] flex-wrap items-center justify-between gap-3 px-6 py-3.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setScreen('dashboard')}
              className="br-heading cursor-pointer text-[20px] font-bold tracking-tight text-[#1A1B1F] hover:text-[#002555]"
            >
              briefready.
            </button>

            <span className="hidden h-5 w-px bg-[#DDD9CE] sm:inline-block" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setScreen('dashboard')}
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-[#43474F] transition-colors hover:bg-[#F7F5F0] hover:text-[#002555]"
            >
              <HomeIcon size={14} />
              <span>Home</span>
            </button>

            <button
              type="button"
              onClick={() => setScreen('dashboard')}
              className="br-btn-outline min-h-[36px] px-3.5 text-xs"
            >
              <ArrowLeftIcon size={14} />
              <span>Client Workspace</span>
            </button>

            <div className="min-w-0 pl-1">
              <div className="flex items-center gap-2">
                <span
                  className="h-3 w-3 shrink-0 rounded-full"
                  style={{ backgroundColor: folderSwatch.hex }}
                  aria-hidden="true"
                />
                <span className="truncate text-sm font-bold text-[#1A1B1F]">
                  {activeMeta.name}
                </span>
                {activeMeta.isSample && (
                  <span className="rounded-full bg-[#D8E2FE] px-2.5 py-0.5 text-[11px] font-semibold text-[#002555]">
                    Sample mode · No AI used
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-[#43474F]">
                Home / Client Dashboard / {activeClient?.name ?? 'Client'} /{' '}
                {activeMeta.name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeProject && (
              <button
                type="button"
                onClick={exportActiveProject}
                className="br-btn-outline min-h-[38px] px-3.5 text-xs"
              >
                <DownloadIcon size={14} />
                Export JSON
              </button>
            )}
          </div>
        </div>

        {/* Section Tabs */}
        <nav
          aria-label="Project workspace sections"
          className="mx-auto flex max-w-[86rem] gap-1 overflow-x-auto border-t border-[#ECE9E0] px-6 py-2"
        >
          {WORKSPACE_TABS.map((tab) => {
            const disabled = tab.requiresProject && !activeProject;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={disabled}
                aria-current={active ? 'page' : undefined}
                onClick={() => setSection(tab.id)}
                className={`shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  active
                    ? 'bg-[#D8E2FE] text-[#002555]'
                    : 'text-[#43474F] hover:bg-[#F7F5F0] hover:text-[#1A1B1F]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Non-blocking Warnings & Storage Notice */}
      {(!storageSaved || warnings.length > 0) && (
        <div className="mx-auto w-full max-w-[86rem] space-y-2 px-6 pt-4">
          {!storageSaved && (
            <p
              role="status"
              className="rounded-xl border border-[#E5A114]/45 bg-[#F4EAD5] px-4 py-2.5 text-xs font-medium text-[#1A1B1F]"
            >
              Browser storage could not save the latest change. Use Export JSON
              to keep a backup copy.
            </p>
          )}
          {warnings.length > 0 && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DDD9CE] bg-[#F4EAD5] px-4 py-2.5 text-xs text-[#1A1B1F]"
            >
              <ul className="space-y-0.5">
                {warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
              <button
                type="button"
                onClick={dismissWarnings}
                className="cursor-pointer font-semibold text-[#002555] underline"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}

      {/* Active Section Content */}
      <main className="mx-auto w-full max-w-[86rem] flex-1 px-6 py-7">
        {section === 'input' && <RequestInputSection />}
        {section === 'analysis' && activeProject && <RequirementAnalysisSection />}
        {section === 'questions' && activeProject && <ClientQuestionsSection />}
        {section === 'checklist' && activeProject && (
          <DeliverablesChecklistSection />
        )}
        {section === 'brief' && activeProject && <EditableBriefSection />}
        {section === 'readiness' && activeProject && <ReadinessSection />}
        {section === 'history' && activeProject && <RequirementHistorySection />}
      </main>

      <footer className="mt-8 border-t border-[#DDD9CE] bg-[#FAF9FE]">
        <div className="mx-auto flex max-w-[86rem] flex-wrap items-center justify-between gap-2 px-6 py-4 text-xs text-[#43474F]">
          <span className="font-semibold text-[#1A1B1F]">
            briefready. — Clarity Before Creation
          </span>
          <span>
            Saved locally in unencrypted browser storage. Always confirm final
            scope directly with your client.
          </span>
        </div>
      </footer>
    </div>
  );
}
