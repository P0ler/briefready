'use client';

import { useState } from 'react';
import {
  AlertTriangleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  HistoryIcon,
  ShieldCheckIcon,
} from './icons';
import {
  computeReadiness,
  formatStateChangeLabel,
  inactiveItems,
  openReviewFlags,
  supersededItems,
} from './selectors';
import { useWorkspaceContext } from './WorkspaceContext';

export function ReadinessSection() {
  const { activeProject, setSection } = useWorkspaceContext();
  const [showFlagDetails, setShowFlagDetails] = useState(false);

  if (!activeProject) return null;

  const readiness = computeReadiness(activeProject);
  const blockers = activeProject.decisions.filter(
    (d) => d.status === 'open' && d.impact === 'quote-blocking'
  );
  const flags = openReviewFlags(activeProject);

  const badgeStyle =
    readiness.statusLabel === 'Ready to quote'
      ? 'bg-[#E3ECDF] text-[#128770]'
      : readiness.statusLabel === 'Blocked before quoting'
        ? 'bg-[#F0DEDB] text-[#BA1A1A]'
        : 'bg-[#F4EAD5] text-[#9A6300]';

  const noticeCount =
    flags.length +
    readiness.pendingDeferredChangesCount +
    readiness.invalidatedChangesCount;

  return (
    <section className="br-fade-in mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="br-section-title">Project readiness</h1>
        <span className="br-mono rounded-lg border border-[#DDD9CE] bg-[#F7F5F0] px-3 py-1.5 text-xs font-medium text-[#43474F]">
          Project v{activeProject.version}
        </span>
      </div>

      {/* Main Status Card */}
      <div className="br-card bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#D8E2FE] text-[#002555]">
              <ShieldCheckIcon size={20} />
            </div>
            <div>
              <span
                className={`inline-block rounded-full px-3 py-0.5 text-xs font-semibold ${badgeStyle}`}
              >
                {readiness.statusLabel}
              </span>
              <p className="mt-1.5 text-[14px] text-[#1A1B1F]">
                {readiness.explanation}
              </p>
            </div>
          </div>
          {blockers.length > 0 && (
            <button
              type="button"
              onClick={() => setSection('questions')}
              className="br-btn-outline text-[13px]"
            >
              Open questions
            </button>
          )}
        </div>

        {/* Metric Breakdown with approved simplified labels */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MetricTile
            label="Reviewed"
            value={readiness.confirmedReviewedCount}
            bg="#E3ECDF"
          />
          <MetricTile
            label="Quote blockers"
            value={readiness.quoteBlockersCount}
            bg="#F0DEDB"
            alert={readiness.quoteBlockersCount > 0}
          />
          <MetricTile
            label="Unclear"
            value={readiness.unclearCount}
            bg="#F4EAD5"
          />
          <MetricTile
            label="Pending review"
            value={readiness.confirmedPendingReviewCount}
            bg="#D8E2FE"
          />
        </div>
      </div>

      {/* Decisions Blocking Quotation */}
      <div className="br-card bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="br-sub-heading">
            Decisions blocking quotation ({blockers.length})
          </h2>
          {blockers.length > 0 && (
            <button
              type="button"
              onClick={() => setSection('questions')}
              className="inline-flex min-h-[40px] cursor-pointer items-center text-[13px] font-semibold text-[#002555] hover:underline"
            >
              Resolve in Questions
            </button>
          )}
        </div>

        {blockers.length === 0 ? (
          <p className="mt-3 text-[14px] text-[#128770]">
            No decisions currently block quotation.
          </p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {blockers.map((d) => (
              <li
                key={d.id}
                className="flex items-start gap-2.5 rounded-xl bg-[#F0DEDB]/55 px-4 py-3 text-[14px] text-[#1A1B1F]"
              >
                <AlertTriangleIcon
                  size={16}
                  className="mt-0.5 shrink-0 text-[#BA1A1A]"
                />
                <div>
                  <p className="font-semibold text-[#BA1A1A]">{d.title}</p>
                  <p className="br-support mt-0.5">{d.question}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Compact Expandable Verification & ClarifyLoop Notices */}
      {noticeCount > 0 && (
        <div className="br-card bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertTriangleIcon
                size={16}
                className={
                  readiness.invalidatedChangesCount > 0
                    ? 'text-[#BA1A1A]'
                    : 'text-[#9A6300]'
                }
              />
              <div>
                <p className="br-card-title">
                  {noticeCount}{' '}
                  {noticeCount === 1
                    ? 'verification notice needs review.'
                    : 'verification notices need review.'}
                </p>
                {readiness.pendingDeferredChangesCount > 0 && (
                  <p className="br-support">
                    {readiness.pendingDeferredChangesCount} deferred{' '}
                    {readiness.pendingDeferredChangesCount === 1
                      ? 'change awaits'
                      : 'changes await'}{' '}
                    client confirmation.
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              aria-expanded={showFlagDetails}
              onClick={() => setShowFlagDetails((v) => !v)}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1 rounded-lg px-3 text-[13px] font-semibold text-[#002555] hover:bg-[#F7F5F0]"
            >
              {showFlagDetails ? (
                <ChevronDownIcon size={14} />
              ) : (
                <ChevronRightIcon size={14} />
              )}
              {showFlagDetails ? 'Hide details' : 'View details'}
            </button>
          </div>

          {showFlagDetails && (
            <div className="mt-3 space-y-2 border-t border-[#ECE9E0] pt-3">
              {readiness.invalidatedChangesCount > 0 && (
                <p className="rounded-xl bg-[#F0DEDB] px-4 py-2.5 text-[13px] font-medium text-[#BA1A1A]">
                  {readiness.invalidatedChangesCount} deferred{' '}
                  {readiness.invalidatedChangesCount === 1
                    ? 'change was'
                    : 'changes were'}{' '}
                  invalidated after target requirements changed.
                </p>
              )}
              {flags.map((f) => (
                <p
                  key={f.id}
                  className="rounded-xl border border-[#DDD9CE] bg-[#FAF9FE] px-4 py-2.5 text-[13px] text-[#43474F]"
                >
                  {f.reason}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function MetricTile({
  label,
  value,
  bg,
  alert = false,
}: {
  label: string;
  value: number;
  bg: string;
  alert?: boolean;
}) {
  return (
    <div className="rounded-xl p-4" style={{ backgroundColor: bg }}>
      <p className="text-[13px] font-medium text-[#43474F]">{label}</p>
      <p
        className={`br-mono mt-1 text-[24px] font-semibold ${
          alert ? 'text-[#BA1A1A]' : 'text-[#1A1B1F]'
        }`}
      >
        {value}
      </p>
    </div>
  );
}

export function RequirementHistorySection() {
  const { activeProject } = useWorkspaceContext();
  if (!activeProject) return null;

  const revisions = [...activeProject.revisions].reverse();
  const superseded = supersededItems(activeProject);
  const inactive = inactiveItems(activeProject);

  return (
    <section className="br-fade-in mx-auto max-w-4xl space-y-6">
      <h1 className="br-section-title">Requirement history</h1>

      {/* Revisions Timeline */}
      <div className="br-card bg-white p-6">
        <div className="mb-4 flex items-center gap-2">
          <HistoryIcon size={18} className="text-[#002555]" />
          <h2 className="br-sub-heading">
            Revisions ({revisions.length})
          </h2>
        </div>

        {revisions.length === 0 ? (
          <p className="text-[14px] text-[#43474F]">
            No revisions recorded yet.
          </p>
        ) : (
          <ol className="space-y-3">
            {revisions.map((rev, idx) => (
              <li
                key={rev.id}
                className="rounded-xl border border-[#ECE9E0] bg-[#FAF9FE] px-4 py-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="br-card-title">{rev.summary}</span>
                  <span className="br-mono text-xs text-[#43474F]">
                    v{revisions.length - idx} ·{' '}
                    {new Date(rev.createdAt).toLocaleString()}
                  </span>
                </div>
                {rev.changes.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {rev.changes.map((c, cIdx) => (
                      <span
                        key={`${rev.id}-${cIdx}`}
                        className="rounded-full border border-[#DDD9CE] bg-white px-2.5 py-0.5 text-[12px] font-medium text-[#43474F]"
                      >
                        {formatStateChangeLabel(c)}
                      </span>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* Superseded Requirements (Removed / Replaced with preserved evidence) */}
      <div className="br-card bg-white p-6">
        <h2 className="br-sub-heading">
          Removed &amp; superseded ({superseded.length})
        </h2>
        <p className="br-support mt-1">
          Original client quotes remain preserved for reference.
        </p>

        {superseded.length === 0 ? (
          <p className="mt-3 text-[14px] text-[#43474F]">
            No requirements have been removed or superseded.
          </p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {superseded.map((item) => (
              <li
                key={item.id}
                className="rounded-xl border border-[#ECE9E0] bg-[#F7F5F0] px-4 py-3"
              >
                <p className="text-[14px] font-medium text-[#43474F] line-through">
                  {item.title}
                </p>
                {item.evidence[0] && (
                  <p className="mt-1 text-xs italic text-[#43474F]">
                    Original phrase: “{item.evidence[0].quote}”
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Inactive Items (DecisionGraph / Manual provenance) */}
      {inactive.length > 0 && (
        <div className="br-card bg-white p-6">
          <h2 className="br-sub-heading">
            Inactive requirements ({inactive.length})
          </h2>
          <ul className="mt-3 space-y-2">
            {inactive.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ECE9E0] bg-[#FAF9FE] px-4 py-3 text-[14px]"
              >
                <span className="font-medium text-[#43474F]">{item.title}</span>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-[#43474F]">
                  {item.deactivationOrigin === 'manual'
                    ? 'Manual pause'
                    : 'Paused by dependency rule'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
