'use client';

import { useState } from 'react';
import {
  DownloadIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  TrashIcon,
} from './icons';
import { downloadTextFile } from './persistence';
import { CopyActionButton, ModalDialog } from './primitives';
import { buildStructuredBrief } from './selectors';
import { useWorkspaceContext } from './WorkspaceContext';

export function EditableBriefSection() {
  const {
    activeProject,
    activeMeta,
    activeClient,
    setBriefDraft,
    resetBriefDraft,
    addBriefSection,
    deleteBriefSection,
    exportActiveProject,
  } = useWorkspaceContext();

  const [addSectionOpen, setAddSectionOpen] = useState(false);
  const [sectionHeading, setSectionHeading] = useState('');
  const [sectionContent, setSectionContent] = useState('');

  if (!activeProject || !activeMeta) return null;

  const compiledText = buildStructuredBrief(
    activeProject,
    activeClient?.name ?? 'Client',
    activeMeta.name,
    activeMeta
  );

  const briefText =
    activeMeta.briefDraft?.base === compiledText
      ? activeMeta.briefDraft.text
      : compiledText;

  const hasCosmeticEdits =
    activeMeta.briefDraft?.base === compiledText &&
    activeMeta.briefDraft.text !== compiledText;

  const slug =
    activeMeta.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'project-brief';

  return (
    <section className="br-fade-in mx-auto max-w-4xl space-y-5">
      {/* Header matching approved screenshot */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="br-section-title text-[26px]">Your project brief</h1>
          <p className="mt-1 text-[15px] text-[#43474F]">
            Review and edit before sharing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSectionHeading('');
              setSectionContent('');
              setAddSectionOpen(true);
            }}
            className="br-btn-outline"
          >
            <PlusIcon size={15} />
            Add section
          </button>
          <button
            type="button"
            onClick={() => downloadTextFile(briefText, `${slug}-brief.txt`)}
            className="br-btn-outline"
          >
            <DownloadIcon size={15} />
            Export .txt
          </button>
          <button
            type="button"
            onClick={exportActiveProject}
            className="br-btn-outline"
          >
            <DownloadIcon size={15} />
            Save JSON
          </button>
          <CopyActionButton text={briefText} label="Copy brief" />
        </div>
      </div>

      {/* Editable White Document Surface matching approved screenshot */}
      <div className="br-card bg-white p-2 sm:p-3">
        <label htmlFor="br-editable-brief" className="sr-only">
          Editable project brief
        </label>
        <textarea
          id="br-editable-brief"
          rows={18}
          value={briefText}
          onChange={(e) => setBriefDraft(compiledText, e.target.value)}
          className="w-full resize-y rounded-xl border-0 bg-white px-5 py-4 text-[15px] leading-7 text-[#1A1B1F] focus:outline-none"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#43474F]">
        <span className="inline-flex items-center gap-1.5">
          <PencilIcon size={13} />
          Editable document · Cosmetic edits here do not alter verified client
          quotes
        </span>
        {hasCosmeticEdits && (
          <button
            type="button"
            onClick={resetBriefDraft}
            className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#002555] hover:underline"
          >
            <RotateCcwIcon size={13} />
            Reset to compiled brief
          </button>
        )}
      </div>

      {/* Custom added sections manager */}
      {activeMeta.customBriefSections.length > 0 && (
        <div className="br-card bg-white p-5">
          <h2 className="text-sm font-bold text-[#1A1B1F]">
            Custom brief sections
          </h2>
          <ul className="mt-3 space-y-2">
            {activeMeta.customBriefSections.map((sec) => (
              <li
                key={sec.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-[#ECE9E0] bg-[#FAF9FE] px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1A1B1F]">
                    {sec.heading}
                  </p>
                  <p className="mt-0.5 text-xs text-[#43474F]">
                    {sec.content || 'To be confirmed'}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Delete section ${sec.heading}`}
                  onClick={() => deleteBriefSection(sec.id)}
                  className="br-icon-btn hover:text-[#BA1A1A]"
                >
                  <TrashIcon size={15} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-xs text-[#43474F]">
        Working draft generated deterministically from one authoritative project
        state. Unresolved fields remain explicitly marked “To be confirmed”.
      </p>

      {/* Add Section Modal */}
      <ModalDialog
        open={addSectionOpen}
        title="Add brief section"
        description="Append a custom section to this project's editable brief."
        onClose={() => setAddSectionOpen(false)}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!sectionHeading.trim()) return;
            addBriefSection(sectionHeading, sectionContent);
            setAddSectionOpen(false);
          }}
        >
          <div>
            <label
              htmlFor="sec-heading"
              className="mb-1 block text-sm font-semibold text-[#1A1B1F]"
            >
              Section heading
            </label>
            <input
              id="sec-heading"
              value={sectionHeading}
              onChange={(e) => setSectionHeading(e.target.value)}
              placeholder="e.g. Hosting & maintenance"
              className="br-input"
            />
          </div>
          <div>
            <label
              htmlFor="sec-content"
              className="mb-1 block text-sm font-semibold text-[#1A1B1F]"
            >
              Details
            </label>
            <textarea
              id="sec-content"
              rows={3}
              value={sectionContent}
              onChange={(e) => setSectionContent(e.target.value)}
              placeholder="Leave blank to mark as To be confirmed"
              className="br-input resize-y"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddSectionOpen(false)}
              className="br-btn-outline"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!sectionHeading.trim()}
              className="br-btn-navy"
            >
              Add section
            </button>
          </div>
        </form>
      </ModalDialog>
    </section>
  );
}
