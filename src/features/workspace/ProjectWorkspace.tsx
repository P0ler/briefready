'use client';

import { ArrowLeftIcon, DownloadIcon, HomeIcon } from './icons';
import { ClientQuestionsSection } from './ClientQuestionsSection';
import { DeliverablesChecklistSection } from './DeliverablesChecklistSection';
import { EditableBriefSection } from './EditableBriefSection';
import { NavGeometricStrip } from './GeometricArt';
import { LiquidGlassNav } from './LiquidGlassNav';
import {
  ReadinessSection,
  RequirementHistorySection,
} from './ReadinessHistorySection';
import { RequestInputSection } from './RequestInputSection';
import { RequirementAnalysisSection } from './RequirementAnalysisSection';
import type { WorkspaceSection } from './types';
import { WarningBanner } from './WarningBanner';
import { useWorkspaceContext } from './WorkspaceContext';

const WORKSPACE_TABS: {
  id: WorkspaceSection;
  label: string;
  requiresProject: boolean;
}[] = [
  { id: 'input', label: 'Request', requiresProject: false },
  { id: 'analysis', label: 'Analysis', requiresProject: true },
  { id: 'questions', label: 'Questions', requiresProject: true },
  { id: 'checklist', label: 'Checklist', requiresProject: true },
  { id: 'brief', label: 'Brief', requiresProject: true },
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

  return (
    <div className="br-fade-in flex min-h-dvh flex-col bg-[#F0F0EE] text-[#1A1B1F]">
      {/* Sticky Workspace Header (Sage top band + Neutral nav band with geometric artwork) */}
      <header className="sticky top-0 z-30">
        <div className="br-workspace-header">
          <div className="mx-auto flex max-w-[86rem] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setScreen('landing')}
                className="br-heading min-h-[44px] cursor-pointer text-[20px] font-bold tracking-tight text-[#1A1B1F]"
              >
                briefready.
              </button>

              <span
                className="hidden h-5 w-px bg-[#A8C3A8]/70 sm:inline-block"
                aria-hidden="true"
              />

              <button
                type="button"
                onClick={() => setScreen('landing')}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-[#1A1B1F] transition-colors hover:bg-white/55"
              >
                <HomeIcon size={15} />
                <span>Home</span>
              </button>

              <button
                type="button"
                onClick={() => setScreen('dashboard')}
                className="br-btn-soft"
              >
                <ArrowLeftIcon size={14} />
                <span>Client Workspace</span>
              </button>

              <div className="min-w-0 pl-1">
                <div className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 shrink-0 rounded-full bg-[#FA8F65]"
                    aria-hidden="true"
                  />
                  <span className="truncate text-sm font-bold text-[#1A1B1F]">
                    {activeMeta.name}
                  </span>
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
                  className="br-btn-charcoal"
                >
                  <DownloadIcon size={14} />
                  Export JSON
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Gooey Liquid Glass Navigation + Bauhaus Geometric Composition */}
        <div className="br-nav-row">
          <div className="mx-auto flex max-w-[86rem] items-center justify-between gap-4 px-4 py-2 sm:px-6">
            <LiquidGlassNav
              embedded
              items={WORKSPACE_TABS.map((tab) => ({
                id: tab.id,
                label: tab.label,
                disabled: tab.requiresProject && !activeProject,
              }))}
              activeId={section}
              onSelect={setSection}
              ariaLabel="Project workspace sections"
            />
            <NavGeometricStrip />
          </div>
        </div>
      </header>

      {/* Non-blocking Warnings & Storage Notice */}
      {(!storageSaved || warnings.length > 0) && (
        <div className="mx-auto w-full max-w-[86rem] space-y-2 px-6 pt-4">
          {!storageSaved && (
            <p
              role="status"
              className="rounded-xl border border-[#E5A114]/45 bg-[#FFF0D9] px-4 py-2.5 text-xs font-medium text-[#1A1B1F]"
            >
              Browser storage could not save the latest change. Use Export JSON
              to keep a backup copy.
            </p>
          )}
          {warnings.length > 0 && (
            <WarningBanner
              warnings={warnings}
              onDismiss={dismissWarnings}
              onOpenQuestions={
                activeProject ? () => setSection('questions') : undefined
              }
            />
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

      <footer className="mt-8 border-t border-[#D4D5CF] bg-[#F0F0EE]">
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
