'use client';

import { ImportMessage } from './ImportMessage';
import { MAX_INPUT } from '@/lib/limits';
import { AlertTriangleIcon, ArrowUpRightIcon } from './icons';
import { briefSampleText } from './example';
import { useWorkspaceContext } from './WorkspaceContext';

export function RequestInputSection() {
  const {
    activeMeta,
    activeProject,
    busy,
    busyLabel,
    error,
    setDraftRequestText,
    analyseRequest,
    loadSampleIntoActiveProject,
    cancelRequest,
  } = useWorkspaceContext();

  if (!activeMeta) return null;

  const text = activeMeta.draftRequestText;

  return (
    <section className="br-fade-in mx-auto max-w-4xl">
      <div className="br-card bg-white p-6 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#43474F]">
          CLIENT WORKSPACE / {activeMeta.name.toUpperCase()}
        </p>

        <h1 className="mt-2 text-[28px] font-bold leading-tight text-[#1A1B1F]">
          What&apos;s the brief?
        </h1>
        <p className="mt-1.5 text-[15px] text-[#43474F]">
          Paste your client&apos;s original project request.
        </p>

        {activeMeta.analysisOutdated && activeProject && (
          <div
            role="status"
            className="mt-4 flex flex-wrap items-center gap-2.5 rounded-xl border border-[#E5A114]/50 bg-[#F4EAD5] px-4 py-3 text-sm text-[#1A1B1F]"
          >
            <AlertTriangleIcon size={16} className="shrink-0 text-[#BA1A1A]" />
            <span>
              You edited the original request text. Re-analyse to refresh
              requirements and source highlights, or keep reviewing your current
              snapshot.
            </span>
          </div>
        )}

        <div className="mt-5">
          <ImportMessage disabled={busy} onText={setDraftRequestText} />
        </div>

        <form
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            void analyseRequest(text);
          }}
        >
          <div className="rounded-2xl border border-[#DDD9CE] bg-white transition-colors focus-within:border-[#002555] focus-within:ring-2 focus-within:ring-[#D8E2FE]">
            <label htmlFor="br-client-request" className="sr-only">
              Original client project request
            </label>
            <textarea
              id="br-client-request"
              rows={6}
              maxLength={MAX_INPUT}
              readOnly={busy}
              value={text}
              onChange={(e) => setDraftRequestText(e.target.value)}
              placeholder={briefSampleText}
              className="w-full resize-y rounded-t-2xl border-0 bg-transparent px-5 pt-4 text-[16px] leading-relaxed text-[#1A1B1F] placeholder:text-[#43474F]/55 focus:outline-none"
            />
            <div className="flex items-center justify-between gap-3 px-5 pb-3.5 pt-2">
              <span className="br-mono text-xs text-[#43474F]">
                {text.length} {text.length === 1 ? 'character' : 'characters'}
                <span className="opacity-65"> / {MAX_INPUT}</span>
              </span>
              <button
                type="button"
                disabled={busy || !text}
                onClick={() => setDraftRequestText('')}
                className="cursor-pointer text-sm font-semibold text-[#1A1B1F] hover:text-[#002555] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Clear
              </button>
            </div>
          </div>

          {busy && (
            <div className="mt-4 space-y-2.5 rounded-xl border border-[#DDD9CE] bg-[#F7F5F0] p-4">
              <p className="text-sm font-medium text-[#002555]">
                {busyLabel ?? 'Analysing request…'}
              </p>
              <div className="br-skeleton h-3 w-3/4" />
              <div className="br-skeleton h-3 w-1/2" />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#BA1A1A]/30 bg-[#F0DEDB] px-4 py-3 text-sm text-[#BA1A1A]"
            >
              <span className="font-medium">{error.message}</span>
              <div className="flex items-center gap-2">
                {error.retryable && text.trim() && (
                  <button
                    type="button"
                    onClick={() => void analyseRequest(text)}
                    className="rounded-lg bg-[#002555] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1B3B6F]"
                  >
                    Try again
                  </button>
                )}
                {error.canOfferSample && (
                  <button
                    type="button"
                    onClick={loadSampleIntoActiveProject}
                    className="rounded-lg border border-[#BA1A1A]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#1A1B1F] hover:bg-[#FAF9FE]"
                  >
                    Load sample data instead
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={loadSampleIntoActiveProject}
              className="br-btn-outline"
            >
              Try example
            </button>

            <div className="flex items-center gap-2.5">
              {busy && (
                <button
                  type="button"
                  onClick={cancelRequest}
                  className="br-btn-outline"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={busy || !text.trim()}
                className="br-btn-navy min-h-[44px] px-5"
              >
                {busy ? 'Analysing…' : 'Analyse request'}
                {!busy && <ArrowUpRightIcon size={15} />}
              </button>
            </div>
          </div>

          <p className="mt-4 text-xs text-[#43474F]">
            Privacy notice: Pasted requests are sent to Groq (external AI
            provider) to draft structured requirements. Remove confidential
            personal details before submitting. Sample mode uses synthetic data
            locally with no AI call.
          </p>
        </form>
      </div>
    </section>
  );
}
