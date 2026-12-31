'use client';

import { useState } from 'react';
import {
  AlertTriangleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  XIcon,
} from './icons';
import { summarizeWarnings } from './selectors';

/**
 * Compact, human-readable warning presentation with expandable technical details.
 * Strictly frontend presentation — preserves original engine/storage warnings verbatim.
 */
export function WarningBanner({
  warnings,
  onDismiss,
  onOpenQuestions,
}: {
  warnings: readonly string[];
  onDismiss: () => void;
  onOpenQuestions?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const summary = summarizeWarnings(warnings);
  if (!summary) return null;

  const isAlert = summary.tone === 'alert';

  return (
    <div
      role="status"
      className={`rounded-xl border px-4 py-3 text-[13px] ${
        isAlert
          ? 'border-[#BA1A1A]/30 bg-[#F0DEDB]/75 text-[#1A1B1F]'
          : 'border-[#DDD9CE] bg-[#F4EAD5]/85 text-[#1A1B1F]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <AlertTriangleIcon
            size={16}
            className={`mt-0.5 shrink-0 ${
              isAlert ? 'text-[#BA1A1A]' : 'text-[#9A6300]'
            }`}
          />
          <div className="min-w-0">
            <span className="font-semibold text-[#1A1B1F]">
              {summary.headline}
            </span>{' '}
            <span className="text-[#43474F]">{summary.subtext}</span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {summary.linkToQuestions && onOpenQuestions && (
            <button
              type="button"
              onClick={onOpenQuestions}
              className="inline-flex min-h-[36px] cursor-pointer items-center rounded-lg px-2.5 text-xs font-semibold text-[#002555] hover:bg-white/70"
            >
              View questions
            </button>
          )}
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-[#43474F] hover:bg-white/70 hover:text-[#1A1B1F]"
          >
            {expanded ? (
              <ChevronDownIcon size={13} />
            ) : (
              <ChevronRightIcon size={13} />
            )}
            Details ({summary.details.length})
          </button>
          <button
            type="button"
            aria-label="Dismiss notices"
            onClick={onDismiss}
            className="br-icon-btn"
          >
            <XIcon size={15} />
          </button>
        </div>
      </div>

      {expanded && (
        <ul className="mt-2.5 list-disc space-y-1 border-t border-[#DDD9CE]/80 pl-5 pt-2.5 text-xs text-[#43474F]">
          {summary.details.map((msg, idx) => (
            <li key={idx}>{msg}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
