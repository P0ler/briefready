'use client';

import { useState } from 'react';
import type { ChangeProposal, Decision } from '@/lib/contracts';
import {
  prioritizeDecisions,
  reopenDecision,
  resolveDecision,
} from '@/lib/engine';
import { MAX_INPUT } from '@/lib/limits';
import {
  CalendarIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FileTextIcon,
  LayoutIcon,
  ListChecksIcon,
  MessageSquareIcon,
  PaletteIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  TrashIcon,
} from './icons';
import { CopyActionButton, ModalDialog } from './primitives';
import {
  briefSampleReplyText,
  briefSampleUncertainReplyText,
} from './example';
import {
  buildFilteredProposal,
  customQuestionPriorityLevel,
  groupProposalChanges,
  highPriorityReason,
  PRIORITY_WEIGHT,
  priorityToCustomImpact,
  resolveDecisionPriority,
} from './selectors';
import type { CustomQuestion, QuestionPriority } from './types';
import { useWorkspaceContext } from './WorkspaceContext';

type PriorityFilter = 'all' | QuestionPriority;

const PRIORITY_STYLE: Record<
  QuestionPriority,
  { label: string; bg: string; fg: string; border: string; iconBg: string }
> = {
  high: {
    label: 'High',
    bg: '#F0DEDB',
    fg: '#BA1A1A',
    border: 'rgba(186, 26, 26, 0.25)',
    iconBg: '#F0DEDB',
  },
  medium: {
    label: 'Medium',
    bg: '#F4EAD5',
    fg: '#9A6300',
    border: 'rgba(154, 99, 0, 0.25)',
    iconBg: '#F4EAD5',
  },
  low: {
    label: 'Low',
    bg: '#D8E2FE',
    fg: '#002555',
    border: 'rgba(0, 37, 85, 0.22)',
    iconBg: '#D8E2FE',
  },
};

function iconForQuestion(text: string) {
  const lower = text.toLowerCase();
  if (/deadline|date|timeline|launch|when/.test(lower)) return CalendarIcon;
  if (/style|design|look|brand|colour|color/.test(lower)) return PaletteIcon;
  if (/page|layout|sitemap|section/.test(lower)) return LayoutIcon;
  if (/criteria|complete|finish|accept|sign/.test(lower)) return ListChecksIcon;
  return FileTextIcon;
}

type UnifiedQuestionItem =
  | {
      kind: 'engine';
      id: string;
      text: string;
      priority: QuestionPriority;
      highReason: string | null;
      decision: Decision;
    }
  | {
      kind: 'custom';
      id: string;
      text: string;
      priority: QuestionPriority;
      highReason: string | null;
      custom: CustomQuestion;
    };

export function ClientQuestionsSection() {
  const {
    activeProject,
    activeMeta,
    busy,
    busyLabel,
    error,
    proposal,
    discardProposal,
    runCommands,
    readClientReply,
    applyApprovedProposal,
    cancelRequest,
    addCustomQuestion,
    updateCustomQuestion,
    updateCustomQuestionPriority,
    deleteCustomQuestion,
    setQuestionTextOverride,
    setQuestionPriorityOverride,
    toggleHideDecision,
    setSection,
  } = useWorkspaceContext();

  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingKind, setEditingKind] = useState<'engine' | 'custom'>('engine');
  const [editingText, setEditingText] = useState('');

  const [addOpen, setAddOpen] = useState(false);
  const [newQText, setNewQText] = useState('');
  const [newQPriority, setNewQPriority] = useState<QuestionPriority>('medium');

  const [expandedAnswerId, setExpandedAnswerId] = useState<string | null>(null);
  const [noteInput, setNoteInput] = useState('');

  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyAppliedNotice, setReplyAppliedNotice] = useState(false);

  if (!activeProject || !activeMeta) return null;

  const ordered = prioritizeDecisions(activeProject.decisions);
  const openDecisions = ordered.filter(
    (d) =>
      d.status === 'open' && !activeMeta.hiddenDecisionIds.includes(d.id)
  );
  const hiddenDecisions = ordered.filter(
    (d) => d.status === 'open' && activeMeta.hiddenDecisionIds.includes(d.id)
  );
  const resolvedDecisions = ordered.filter((d) => d.status === 'resolved');
  const deactivatedDecisions = ordered.filter((d) => d.status === 'deactivated');

  const displayQuestion = (d: Decision) =>
    activeMeta.questionTextOverrides[d.id] ?? d.question;

  // Merge engine decisions + custom questions and sort strictly High → Medium → Low
  const allQuestions: UnifiedQuestionItem[] = [
    ...openDecisions.map((dec): UnifiedQuestionItem => {
      const priority = resolveDecisionPriority(
        activeProject,
        dec,
        activeMeta.questionPriorityOverrides
      );
      return {
        kind: 'engine',
        id: dec.id,
        text: displayQuestion(dec),
        priority,
        highReason:
          priority === 'high'
            ? highPriorityReason(
                activeProject,
                dec,
                activeMeta.questionPriorityOverrides?.[dec.id] === 'high'
              )
            : null,
        decision: dec,
      };
    }),
    ...activeMeta.customQuestions.map((cq): UnifiedQuestionItem => {
      const priority = customQuestionPriorityLevel(cq.priority);
      return {
        kind: 'custom',
        id: cq.id,
        text: cq.text,
        priority,
        highReason:
          priority === 'high'
            ? 'Marked high priority to clarify before planning or quotation.'
            : null,
        custom: cq,
      };
    }),
  ].sort((a, b) => PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority]);

  const counts = {
    all: allQuestions.length,
    high: allQuestions.filter((q) => q.priority === 'high').length,
    medium: allQuestions.filter((q) => q.priority === 'medium').length,
    low: allQuestions.filter((q) => q.priority === 'low').length,
  };

  const visibleQuestions =
    priorityFilter === 'all'
      ? allQuestions
      : allQuestions.filter((q) => q.priority === priorityFilter);

  // Copy All Questions in priority order (High -> Medium -> Low)
  const copyAllPayload =
    allQuestions.length > 0
      ? `Hi, thanks for your project request. Before we finalise the scope and quote, could you clarify a few quick points?\n\n${allQuestions
          .map((q, idx) => `${idx + 1}. ${q.text}`)
          .join('\n')}`
      : '';

  function startEdit(id: string, kind: 'engine' | 'custom', current: string) {
    setEditingId(id);
    setEditingKind(kind);
    setEditingText(current);
  }

  function saveEdit() {
    if (!editingId || !editingText.trim()) return;
    if (editingKind === 'engine') {
      setQuestionTextOverride(editingId, editingText);
    } else {
      updateCustomQuestion(editingId, editingText);
    }
    setEditingId(null);
  }

  function handlePriorityChange(
    item: UnifiedQuestionItem,
    next: QuestionPriority
  ) {
    if (item.kind === 'engine') {
      setQuestionPriorityOverride(item.id, next);
    } else {
      updateCustomQuestionPriority(item.id, priorityToCustomImpact(next));
    }
  }

  return (
    <section className="br-fade-in mx-auto max-w-4xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="br-section-title text-[26px]">
            Questions for your client
          </h1>
          <p className="mt-1 text-[15px] text-[#43474F]">
            Resolve uncertainty before development.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setReplyOpen((v) => !v);
              setReplyAppliedNotice(false);
            }}
            className="br-btn-outline"
          >
            <MessageSquareIcon size={15} />
            Paste client reply
          </button>
          {copyAllPayload && (
            <CopyActionButton text={copyAllPayload} label="Copy all" />
          )}
          {copyAllPayload && (
            <>
              <a className="br-btn-outline" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(copyAllPayload)}`}>WhatsApp</a>
              <a className="br-btn-outline" href={`mailto:?subject=${encodeURIComponent('A few questions about your project')}&body=${encodeURIComponent(copyAllPayload)}`}>Email</a>
            </>
          )}
        </div>
      </div>

      {replyAppliedNotice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#128770]/35 bg-[#E3ECDF] px-4 py-3 text-sm font-medium text-[#1A1B1F]"
        >
          <span>
            Approved changes applied to the project brief with preserved
            revision history.
          </span>
          <button
            type="button"
            onClick={() => setSection('analysis')}
            className="cursor-pointer font-semibold text-[#002555] underline"
          >
            View updated analysis
          </button>
        </div>
      )}

      {/* ClarifyLoop — Paste Client Reply & Proposed Diff Reviewer */}
      {(replyOpen || proposal) && (
        <div className="br-card border-[#002555]/25 bg-white p-6">
          {proposal ? (
            <ProposalReviewer
              proposal={proposal}
              onApply={(filtered) => {
                if (applyApprovedProposal(filtered)) {
                  setReplyAppliedNotice(true);
                  setReplyText('');
                  setReplyOpen(false);
                }
              }}
              onDiscard={discardProposal}
            />
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void readClientReply(replyText);
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#1A1B1F]">
                    Paste client reply (ClarifyLoop)
                  </h2>
                  <p className="text-xs text-[#43474F]">
                    Proposed changes are checked against exact reply quotes and
                    never applied until you approve them.
                  </p>
                </div>
                {activeMeta.isSample && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setReplyText(briefSampleReplyText)}
                      className="cursor-pointer rounded-full bg-[#D8E2FE] px-3 py-1 text-xs font-semibold text-[#002555]"
                    >
                      Fill definitive sample reply
                    </button>
                    <button
                      type="button"
                      onClick={() => setReplyText(briefSampleUncertainReplyText)}
                      className="cursor-pointer rounded-full bg-[#F4EAD5] px-3 py-1 text-xs font-semibold text-[#1A1B1F]"
                    >
                      Fill uncertain revision sample
                    </button>
                  </div>
                )}
              </div>

              <textarea
                rows={4}
                maxLength={MAX_INPUT}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Paste your client's email or WhatsApp reply here…"
                className="br-input resize-y text-[15px]"
              />

              {busy && (
                <p className="text-xs font-medium text-[#002555]">
                  {busyLabel ?? 'Reading client reply…'}
                </p>
              )}

              {error && (
                <p
                  role="alert"
                  className="rounded-lg bg-[#F0DEDB] px-3 py-2 text-xs font-medium text-[#BA1A1A]"
                >
                  {error.message}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[#43474F]">
                  Client replies are sent to Groq for proposal drafting (unless
                  using sample mode).
                </span>
                <div className="flex items-center gap-2">
                  {busy && (
                    <button
                      type="button"
                      onClick={cancelRequest}
                      className="br-btn-outline text-xs"
                    >
                      Cancel
                    </button>
                  )}
                  {activeMeta.isSample && replyText.trim() && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void readClientReply(replyText, true)}
                      className="br-btn-outline text-xs"
                    >
                      Run local sample diff
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={busy || !replyText.trim()}
                    className="br-btn-navy"
                  >
                    Find proposed changes
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Clarification Priority Header & Filter Bar */}
      <div className="br-card flex flex-wrap items-center justify-between gap-3 bg-white px-5 py-3.5">
        <div>
          <h2 className="text-sm font-bold text-[#002555]">
            Clarification Priority
          </h2>
          <p className="text-xs text-[#43474F]">
            Ordered High → Medium → Low from ScopeGuard impact &amp;
            DecisionGraph dependencies.
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter questions by priority"
          className="flex flex-wrap items-center gap-1.5"
        >
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'high', label: `High (${counts.high})` },
              { id: 'medium', label: `Medium (${counts.medium})` },
              { id: 'low', label: `Low (${counts.low})` },
            ] as const
          ).map((pill) => {
            const active = priorityFilter === pill.id;
            const style =
              pill.id === 'all'
                ? active
                  ? { backgroundColor: '#002555', color: '#FFFFFF', borderColor: '#002555' }
                  : { backgroundColor: '#FAF9FE', color: '#43474F', borderColor: '#DDD9CE' }
                : active
                  ? {
                      backgroundColor: PRIORITY_STYLE[pill.id].bg,
                      color: PRIORITY_STYLE[pill.id].fg,
                      borderColor: PRIORITY_STYLE[pill.id].fg,
                    }
                  : {
                      backgroundColor: '#FAF9FE',
                      color: '#43474F',
                      borderColor: '#DDD9CE',
                    };

            return (
              <button
                key={pill.id}
                type="button"
                aria-pressed={active}
                onClick={() => setPriorityFilter(pill.id)}
                style={style}
                className="cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors"
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Prioritized Horizontal Question Rows */}
      <div className="space-y-3">
        {visibleQuestions.map((item) => {
          const Icon = iconForQuestion(item.text);
          const pStyle = PRIORITY_STYLE[item.priority];
          const isEditing =
            editingId === item.id && editingKind === item.kind;
          const isAnswerOpen =
            item.kind === 'engine' && expandedAnswerId === item.id;
          const pc =
            item.kind === 'engine' ? item.decision.pendingChange : undefined;

          return (
            <div
              key={item.id}
              className="br-card bg-white px-5 py-4 transition-colors hover:border-[#C5BFB2]"
            >
              <div className="flex items-start gap-4">
                <div
                  className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={{ backgroundColor: pStyle.iconBg, color: pStyle.fg }}
                >
                  <Icon size={18} />
                </div>

                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <form
                      className="flex flex-wrap gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        saveEdit();
                      }}
                    >
                      <input
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        className="br-input flex-1 py-1.5"
                      />
                      <button
                        type="submit"
                        className="br-btn-navy min-h-[36px] text-xs"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="br-btn-outline min-h-[36px] text-xs"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <>
                      <p className="text-[15px] font-bold text-[#1A1B1F]">
                        {item.text}
                      </p>

                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                        {/* Compact Priority Pill */}
                        <span
                          style={{
                            backgroundColor: pStyle.bg,
                            color: pStyle.fg,
                            borderColor: pStyle.border,
                          }}
                          className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                        >
                          {pStyle.label} Priority
                        </span>

                        {/* Inline Manual Priority Selector */}
                        <label className="sr-only" htmlFor={`prio-${item.id}`}>
                          Priority for {item.text}
                        </label>
                        <select
                          id={`prio-${item.id}`}
                          aria-label={`Change priority for ${item.text}`}
                          value={item.priority}
                          onChange={(e) =>
                            handlePriorityChange(
                              item,
                              e.target.value as QuestionPriority
                            )
                          }
                          className="cursor-pointer rounded-full border border-[#DDD9CE] bg-[#FAF9FE] px-2 py-0.5 text-[11px] font-medium text-[#43474F] focus:border-[#002555] focus:outline-none"
                        >
                          <option value="high">Set: High</option>
                          <option value="medium">Set: Medium</option>
                          <option value="low">Set: Low</option>
                        </select>

                        {item.kind === 'custom' && (
                          <span className="text-[#43474F]">Added by you</span>
                        )}

                        {pc && (
                          <span className="rounded-full bg-[#D8E2FE] px-2 py-0.5 text-[11px] font-semibold text-[#002555]">
                            Pending {pc.operation.kind} · {pc.status}
                          </span>
                        )}

                        {item.kind === 'engine' && (
                          <button
                            type="button"
                            onClick={() => {
                              setExpandedAnswerId((cur) =>
                                cur === item.id ? null : item.id
                              );
                              setNoteInput('');
                            }}
                            className="inline-flex cursor-pointer items-center gap-0.5 font-semibold text-[#002555] hover:underline"
                          >
                            {isAnswerOpen ? (
                              <ChevronDownIcon size={12} />
                            ) : (
                              <ChevronRightIcon size={12} />
                            )}
                            Record answer
                          </button>
                        )}
                      </div>

                      {item.highReason && (
                        <p className="mt-1.5 text-xs text-[#BA1A1A]">
                          {item.highReason}
                        </p>
                      )}
                    </>
                  )}
                </div>

                {!isEditing && (
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Edit question: ${item.text}`}
                      onClick={() => startEdit(item.id, item.kind, item.text)}
                      className="br-icon-btn"
                    >
                      <PencilIcon size={16} />
                    </button>
                    <CopyActionButton
                      text={item.text}
                      variant="icon"
                      ariaLabel={`Copy question: ${item.text}`}
                    />
                    <button
                      type="button"
                      aria-label={
                        item.kind === 'engine'
                          ? `Hide question: ${item.text}`
                          : `Delete question: ${item.text}`
                      }
                      title={
                        item.kind === 'engine'
                          ? 'Hide from outgoing list'
                          : 'Delete custom question'
                      }
                      onClick={() => {
                        if (item.kind === 'engine') {
                          toggleHideDecision(item.id);
                        } else {
                          deleteCustomQuestion(item.id);
                        }
                      }}
                      className="br-icon-btn hover:text-[#BA1A1A]"
                    >
                      <TrashIcon size={16} />
                    </button>
                  </div>
                )}
              </div>

              {/* Optional expandable DecisionGraph / PendingChange resolution controls */}
              {item.kind === 'engine' && isAnswerOpen && (
                <div className="mt-4 border-t border-[#ECE9E0] pt-3.5">
                  {pc && pc.status === 'pending' ? (
                    <div className="space-y-3 rounded-xl bg-[#FAF9FE] p-3.5">
                      <p className="text-xs font-semibold text-[#002555]">
                        Deferred change requires verified client reply evidence
                      </p>
                      <p className="text-xs text-[#43474F]">
                        Proposal quote: “{pc.proposalEvidence[0]?.quote}”.
                        Confirming a deferred scope revision or removal cannot
                        be authorized by a freelancer click alone — paste the
                        client&apos;s definitive reply using{' '}
                        <button
                          type="button"
                          onClick={() => setReplyOpen(true)}
                          className="cursor-pointer font-semibold text-[#002555] underline"
                        >
                          Paste client reply
                        </button>
                        .
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {item.decision.options
                          .filter((o) => o.id !== pc.acceptOptionId)
                          .map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                runCommands((ctx) =>
                                  resolveDecision({
                                    ...ctx,
                                    decisionId: item.decision.id,
                                    answer: {
                                      optionId: opt.id,
                                      text: opt.label,
                                      evidence: [],
                                    },
                                  })
                                );
                                setExpandedAnswerId(null);
                              }}
                              className="br-btn-outline min-h-[34px] text-xs"
                            >
                              {opt.label}
                            </button>
                          ))}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {item.decision.options.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {item.decision.options.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                runCommands((ctx) =>
                                  resolveDecision({
                                    ...ctx,
                                    decisionId: item.decision.id,
                                    answer: {
                                      optionId: opt.id,
                                      text: opt.label,
                                      evidence: [],
                                    },
                                  })
                                );
                                setExpandedAnswerId(null);
                              }}
                              className="br-btn-outline min-h-[34px] text-xs"
                            >
                              {opt.label}
                            </button>
                          ))}
                          <span className="inline-flex items-center rounded-full bg-[#F7F5F0] px-3 py-1 text-xs text-[#43474F]">
                            Not decided yet? Leave open
                          </span>
                        </div>
                      )}
                      <form
                        className="flex flex-wrap gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!noteInput.trim()) return;
                          runCommands((ctx) =>
                            resolveDecision({
                              ...ctx,
                              decisionId: item.decision.id,
                              answer: {
                                optionId: null,
                                text: noteInput.trim(),
                                evidence: [],
                              },
                            })
                          );
                          setNoteInput('');
                          setExpandedAnswerId(null);
                        }}
                      >
                        <input
                          value={noteInput}
                          onChange={(e) => setNoteInput(e.target.value)}
                          placeholder="Other / builder note (does not fabricate client confirmation)"
                          className="br-input flex-1 py-1.5 text-sm"
                        />
                        <button
                          type="submit"
                          disabled={!noteInput.trim()}
                          className="br-btn-navy min-h-[36px] text-xs"
                        >
                          Save note
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {visibleQuestions.length === 0 && (
          <div className="br-card bg-white p-6 text-center text-sm text-[#43474F]">
            {priorityFilter === 'all'
              ? 'No open questions remaining.'
              : `No ${PRIORITY_STYLE[priorityFilter].label.toLowerCase()}-priority questions right now.`}
          </div>
        )}

        {/* Full-width "+ Add question" bar */}
        <button
          type="button"
          onClick={() => {
            setNewQText('');
            setNewQPriority('medium');
            setAddOpen(true);
          }}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-[#DDD9CE] bg-white py-3.5 text-sm font-semibold text-[#1A1B1F] transition-colors hover:border-[#002555] hover:bg-[#F7F5F0]"
        >
          <PlusIcon size={16} />
          Add question
        </button>
      </div>

      {/* Answered Questions with PR #6 Reopen Control */}
      {resolvedDecisions.length > 0 && (
        <div className="space-y-2.5 pt-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-[#43474F]">
            Answered ({resolvedDecisions.length})
          </h2>
          {resolvedDecisions.map((dec) => (
            <div
              key={dec.id}
              className="br-card flex flex-wrap items-center justify-between gap-3 bg-white/90 px-5 py-3.5"
            >
              <div className="min-w-0">
                <p className="text-sm text-[#43474F]">{dec.question}</p>
                <p className="mt-0.5 text-sm font-bold text-[#1A1B1F]">
                  {dec.answer?.text}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#43474F]">
                  <span>
                    {dec.answer?.evidence.length
                      ? 'Verified from client reply'
                      : 'Builder note (not client-confirmed)'}
                  </span>
                  {dec.pendingChange && (
                    <span className="rounded-full bg-[#F7F5F0] px-2 py-0.5 font-medium">
                      Deferred change: {dec.pendingChange.status}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                title="Reopen decision (does not undo already-applied scope changes)"
                onClick={() =>
                  runCommands((ctx) =>
                    reopenDecision({ ...ctx, decisionId: dec.id })
                  )
                }
                className="br-btn-outline min-h-[34px] text-xs"
              >
                <RotateCcwIcon size={13} />
                Reopen
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Deactivated Decisions (DecisionGraph provenance) */}
      {deactivatedDecisions.length > 0 && (
        <div className="space-y-2 pt-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-[#43474F]">
            Not currently needed ({deactivatedDecisions.length})
          </h2>
          {deactivatedDecisions.map((dec) => (
            <div
              key={dec.id}
              className="br-card flex flex-wrap items-center justify-between gap-2 bg-[#F7F5F0] px-5 py-3 text-sm text-[#43474F]"
            >
              <span className="line-through">{dec.question}</span>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium">
                {dec.deactivationOrigin === 'manual'
                  ? 'Manually paused'
                  : 'Deactivated by dependency rule'}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Hidden engine questions restore */}
      {hiddenDecisions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#43474F]">
          <span>
            {hiddenDecisions.length} hidden{' '}
            {hiddenDecisions.length === 1 ? 'question' : 'questions'}:
          </span>
          {hiddenDecisions.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => toggleHideDecision(d.id)}
              className="cursor-pointer font-semibold text-[#002555] underline"
            >
              Restore “{d.title}”
            </button>
          ))}
        </div>
      )}

      {/* Add Custom Question Modal */}
      <ModalDialog
        open={addOpen}
        title="Add clarification question"
        onClose={() => setAddOpen(false)}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newQText.trim()) return;
            addCustomQuestion(newQText, priorityToCustomImpact(newQPriority));
            setAddOpen(false);
          }}
        >
          <div>
            <label
              htmlFor="new-q-text"
              className="mb-1 block text-sm font-semibold text-[#1A1B1F]"
            >
              Question
            </label>
            <textarea
              id="new-q-text"
              rows={3}
              value={newQText}
              onChange={(e) => setNewQText(e.target.value)}
              placeholder="e.g. Do you already have a domain name and hosting provider?"
              className="br-input resize-y"
            />
          </div>
          <div>
            <label
              htmlFor="new-q-priority"
              className="mb-1 block text-sm font-semibold text-[#1A1B1F]"
            >
              Clarification Priority
            </label>
            <select
              id="new-q-priority"
              value={newQPriority}
              onChange={(e) =>
                setNewQPriority(e.target.value as QuestionPriority)
              }
              className="br-input"
            >
              <option value="high">High Priority (blocks planning/quote)</option>
              <option value="medium">Medium Priority (shapes scope/design)</option>
              <option value="low">Low Priority (non-critical detail)</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="br-btn-outline"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!newQText.trim()}
              className="br-btn-navy"
            >
              Add question
            </button>
          </div>
        </form>
      </ModalDialog>
    </section>
  );
}

function ProposalReviewer({
  proposal,
  onApply,
  onDiscard,
}: {
  proposal: ChangeProposal;
  onApply: (approved: ChangeProposal) => void;
  onDiscard: () => void;
}) {
  const { activeProject } = useWorkspaceContext();
  const [skippedKeys, setSkippedKeys] = useState<string[]>([]);

  if (!activeProject) return null;

  const rows = groupProposalChanges(activeProject, proposal);
  const selectedRows = rows.filter((r) => !skippedKeys.includes(r.key));
  const setAsideFlags = proposal.reviewFlags.filter((f) => f.itemId === null);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-bold text-[#1A1B1F]">
          {rows.length > 0
            ? 'Review proposed changes from client reply'
            : 'No verified changes found in this reply'}
        </h2>
        <p className="text-xs text-[#43474F]">
          Tick the changes you approve. Unticked items will not modify your
          project brief.
        </p>
      </div>

      <ul className="space-y-2.5">
        {rows.map((row) => {
          const checked = !skippedKeys.includes(row.key);
          const badgeBg =
            row.tone === 'confirmed'
              ? 'bg-[#E3ECDF] text-[#128770]'
              : row.tone === 'unclear'
                ? 'bg-[#F4EAD5] text-[#1A1B1F]'
                : row.tone === 'missing'
                  ? 'bg-[#F0DEDB] text-[#BA1A1A]'
                  : 'bg-[#F7F5F0] text-[#43474F]';

          return (
            <li
              key={row.key}
              className="rounded-xl border border-[#DDD9CE] bg-[#FAF9FE] p-4"
            >
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    setSkippedKeys((prev) =>
                      prev.includes(row.key)
                        ? prev.filter((k) => k !== row.key)
                        : [...prev, row.key]
                    )
                  }
                  className="mt-1 h-4 w-4 accent-[#002555]"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <span
                    className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badgeBg}`}
                  >
                    {row.label}
                  </span>
                  {row.before && (
                    <p className="text-xs text-[#43474F] line-through">
                      {row.before}
                    </p>
                  )}
                  <p className="text-sm font-bold text-[#1A1B1F]">{row.title}</p>
                  {row.detail && (
                    <p className="text-xs text-[#43474F]">{row.detail}</p>
                  )}
                  {row.evidence[0] && (
                    <p className="rounded-lg bg-white px-3 py-1.5 text-xs italic text-[#43474F]">
                      Quote: “{row.evidence[0].quote}”
                    </p>
                  )}
                </div>
              </label>
            </li>
          );
        })}
      </ul>

      {setAsideFlags.length > 0 && (
        <div className="rounded-xl border border-[#BA1A1A]/25 bg-[#F0DEDB]/45 p-3 text-xs text-[#1A1B1F]">
          <p className="font-semibold text-[#BA1A1A]">Set aside / flagged:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {setAsideFlags.map((f) => (
              <li key={f.id}>{f.reason}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        {selectedRows.length > 0 && (
          <button
            type="button"
            onClick={() =>
              onApply(
                buildFilteredProposal(activeProject, proposal, selectedRows)
              )
            }
            className="br-btn-navy"
          >
            Approve {selectedRows.length}{' '}
            {selectedRows.length === 1 ? 'change' : 'changes'}
          </button>
        )}
        <button type="button" onClick={onDiscard} className="br-btn-outline">
          Discard proposal
        </button>
      </div>
    </div>
  );
}
