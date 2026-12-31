'use client';

import {
  AlertTriangleIcon,
  HistoryIcon,
  ShieldCheckIcon,
} from './icons';
import {
  computeReadiness,
  inactiveItems,
  openReviewFlags,
  supersededItems,
} from './selectors';
import { useWorkspaceContext } from './WorkspaceContext';

export function ReadinessSection() {
  const { activeProject, setSection } = useWorkspaceContext();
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
        : 'bg-[#F4EAD5] text-[#1A1B1F]';

  return (
    <section className="br-fade-in mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="br-section-title text-[26px]">Project readiness</h1>
        <p className="mt-1 text-[15px] text-[#43474F]">
          Explainable ScopeGuard checks — no arbitrary readiness percentages.
        </p>
      </div>

      {/* Main Status Card */}
      <div className="br-card bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#D8E2FE] text-[#002555]">
              <ShieldCheckIcon size={20} />
            </div>
            <div>
              <span
                className={`inline-block rounded-full px-3 py-0.5 text-xs font-bold ${badgeStyle}`}
              >
                {readiness.statusLabel}
              </span>
              <p className="mt-1 text-sm text-[#1A1B1F]">
                {readiness.explanation}
              </p>
            </div>
          </div>
          <span className="br-mono rounded-lg bg-[#F7F5F0] px-3 py-1.5 text-xs font-semibold text-[#43474F]">
            Project v{activeProject.version}
          </span>
        </div>

        {/* Explainable Metric Breakdown */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MetricTile
            label="Reviewed confirmed"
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
            label="Unclear phrases"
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

      {/* Quote Blockers List */}
      <div className="br-card bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[#1A1B1F]">
            Quote-blocking decisions ({blockers.length})
          </h2>
          {blockers.length > 0 && (
            <button
              type="button"
              onClick={() => setSection('questions')}
              className="cursor-pointer text-xs font-semibold text-[#002555] underline"
            >
              Resolve in Questions
            </button>
          )}
        </div>
        {blockers.length === 0 ? (
          <p className="mt-3 text-sm text-[#128770]">
            No open quote-blocking gaps remain.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {blockers.map((d) => (
              <li
                key={d.id}
                className="flex items-start gap-2.5 rounded-xl bg-[#F0DEDB]/55 px-4 py-3 text-sm text-[#1A1B1F]"
              >
                <AlertTriangleIcon
                  size={16}
                  className="mt-0.5 shrink-0 text-[#BA1A1A]"
                />
                <div>
                  <p className="font-semibold text-[#BA1A1A]">{d.title}</p>
                  <p className="text-xs text-[#43474F]">{d.question}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Open Review Flags & Deferred Changes */}
      {(flags.length > 0 ||
        readiness.pendingDeferredChangesCount > 0 ||
        readiness.invalidatedChangesCount > 0) && (
        <div className="br-card bg-white p-6 space-y-3">
          <h2 className="text-base font-bold text-[#1A1B1F]">
            Open verification &amp; ClarifyLoop notices
          </h2>
          {readiness.pendingDeferredChangesCount > 0 && (
            <p className="rounded-xl bg-[#F4EAD5] px-4 py-2.5 text-sm text-[#1A1B1F]">
              {readiness.pendingDeferredChangesCount} deferred client{' '}
              {readiness.pendingDeferredChangesCount === 1
                ? 'change is'
                : 'changes are'}{' '}
              awaiting definitive confirmation.
            </p>
          )}
          {readiness.invalidatedChangesCount > 0 && (
            <p className="rounded-xl bg-[#F0DEDB] px-4 py-2.5 text-sm font-medium text-[#BA1A1A]">
              {readiness.invalidatedChangesCount} deferred{' '}
              {readiness.invalidatedChangesCount === 1 ? 'change was' : 'changes were'}{' '}
              invalidated after target requirements changed.
            </p>
          )}
          {flags.map((f) => (
            <p
              key={f.id}
              className="rounded-xl border border-[#DDD9CE] bg-[#FAF9FE] px-4 py-2.5 text-xs text-[#43474F]"
            >
              {f.reason}
            </p>
          ))}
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
      <p className="text-xs font-semibold text-[#43474F]">{label}</p>
      <p
        className={`br-mono mt-1 text-2xl font-bold ${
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
      <div>
        <h1 className="br-section-title text-[26px]">Requirement history</h1>
        <p className="mt-1 text-[15px] text-[#43474F]">
          Every approved scope change, review, and superseded requirement is
          preserved chronologically.
        </p>
      </div>

      {/* Revisions Timeline */}
      <div className="br-card bg-white p-6">
        <div className="mb-4 flex items-center gap-2">
          <HistoryIcon size={18} className="text-[#002555]" />
          <h2 className="text-base font-bold text-[#1A1B1F]">
            Revision log ({revisions.length})
          </h2>
        </div>

        {revisions.length === 0 ? (
          <p className="text-sm text-[#43474F]">No revisions recorded yet.</p>
        ) : (
          <ol className="space-y-3">
            {revisions.map((rev, idx) => (
              <li
                key={rev.id}
                className="rounded-xl border border-[#ECE9E0] bg-[#FAF9FE] px-4 py-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[#1A1B1F]">
                    {rev.summary}
                  </span>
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
                        className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#43474F] border border-[#DDD9CE]"
                      >
                        {c.type.replaceAll('_', ' ')}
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
        <h2 className="text-base font-bold text-[#1A1B1F]">
          Removed &amp; superseded requirements ({superseded.length})
        </h2>
        <p className="mt-1 text-xs text-[#43474F]">
          Removing a requirement supersedes it while preserving original client
          quotes for auditability.
        </p>

        {superseded.length === 0 ? (
          <p className="mt-3 text-sm text-[#43474F]">
            No requirements have been removed or superseded.
          </p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {superseded.map((item) => (
              <li
                key={item.id}
                className="rounded-xl border border-[#ECE9E0] bg-[#F7F5F0] px-4 py-3"
              >
                <p className="text-sm font-semibold text-[#43474F] line-through">
                  {item.title}
                </p>
                {item.evidence[0] && (
                  <p className="mt-1 text-xs italic text-[#43474F]">
                    Preserved quote: “{item.evidence[0].quote}”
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
          <h2 className="text-base font-bold text-[#1A1B1F]">
            Inactive requirements ({inactive.length})
          </h2>
          <ul className="mt-3 space-y-2">
            {inactive.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ECE9E0] bg-[#FAF9FE] px-4 py-3 text-sm"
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
