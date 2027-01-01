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
  MoreHorizontalIcon,
  PaletteIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  TrashIcon,
} from './icons';
import {
  CopyActionButton,
  DropdownMenu,
  MenuItem,
  ModalDialog,
} from './primitives';
import {
  briefSampleReplyText,
  briefSampleUncertainReplyText,
} from './example';
import {
  buildFilteredProposal,
  customQuestionPriorityLevel,
  describePendingOperation,
  groupProposalChanges,
  highPriorityReason,
  highestEvidenceSequence,
  newerReplySourcesForSequence,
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
    bg: '#FCE4DC',
    fg: '#BA1A1A',
    border: 'rgba(186, 26, 26, 0.25)',
    iconBg: '#FCE4DC',
  },
  medium: {
    label: 'Medium',
    bg: '#FFF0D9',
    fg: '#8A5800',
    border: 'rgba(154, 99, 0, 0.25)',
    iconBg: '#FFF0D9',
  },
  low: {
    label: 'Low',
    bg: '#E1F2FB',
    fg: '#1A1B1F',
    border: 'rgba(26, 27, 31, 0.16)',
    iconBg: '#E1F2FB',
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
    confirmPendingChangeDecision,
    applyPendingChangesBatch,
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

  // Single-decision builder verification state for pendingChange acceptance
  const [singleSourceId, setSingleSourceId] = useState<string>('');
  const [singleQuote, setSingleQuote] = useState('');
  const [singleNewReply, setSingleNewReply] = useState('');
  const [singleAuthError, setSingleAuthError] = useState<string | null>(null);

  // Multi-decision atomic batch verification modal (applyAuthorizedBatch)
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchSelectedIds, setBatchSelectedIds] = useState<string[]>([]);
  const [batchSourceId, setBatchSourceId] = useState<string>('');
  const [batchQuote, setBatchQuote] = useState('');
  const [batchNewReply, setBatchNewReply] = useState('');
  const [batchError, setBatchError] = useState<string | null>(null);

  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyAppliedNotice, setReplyAppliedNotice] = useState(false);

  if (!activeProject || !activeMeta) return null;

  const openPendingDecisions = activeProject.decisions.filter(
    (d) => d.status === 'open' && d.pendingChange?.status === 'pending'
  );

  function openBatchModal(preferredSourceId?: string, preferredQuote?: string) {
    const latestReply = [...activeProject!.sources]
      .reverse()
      .find((s) => s.kind === 'reply');
    const chosenId = preferredSourceId ?? latestReply?.id ?? '';
    const chosenSource = activeProject!.sources.find((s) => s.id === chosenId);
    setBatchSelectedIds([]);
    setBatchSourceId(chosenId);
    setBatchQuote(preferredQuote ?? chosenSource?.text ?? '');
    setBatchNewReply('');
    setBatchError(null);
    setBatchOpen(true);
  }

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
        highReason: null,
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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="br-section-title">Questions for client</h1>

        <div className="flex flex-wrap items-center gap-2">
          {openPendingDecisions.length >= 2 && (
            <button
              type="button"
              onClick={() => openBatchModal()}
              className="br-btn-sky text-xs"
            >
              Batch verify ({openPendingDecisions.length})
            </button>
          )}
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
              <a
                className="br-btn-outline"
                target="_blank"
                rel="noreferrer"
                href={`https://wa.me/?text=${encodeURIComponent(copyAllPayload)}`}
              >
                WhatsApp
              </a>
              <a
                className="br-btn-outline"
                href={`mailto:?subject=${encodeURIComponent('A few questions about your project')}&body=${encodeURIComponent(copyAllPayload)}`}
              >
                Email
              </a>
            </>
          )}
        </div>
      </div>

      {replyAppliedNotice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#128770]/35 bg-[#E2ECE0] px-4 py-3 text-sm font-medium text-[#1A1B1F]"
        >
          <span>
            Approved changes applied to the project brief with preserved
            revision history.
          </span>
          <button
            type="button"
            onClick={() => setSection('analysis')}
            className="cursor-pointer font-semibold text-[#1A1B1F] underline"
          >
            View updated analysis
          </button>
        </div>
      )}

      {/* ClarifyLoop — Paste Client Reply & Proposed Diff Reviewer */}
      {(replyOpen || proposal) && (
        <div className="br-card border-[#1A1B1F]/25 bg-white p-6">
          {proposal ? (
            <ProposalReviewer
              proposal={proposal}
              openPendingCount={openPendingDecisions.length}
              onApply={(filtered) => {
                if (applyApprovedProposal(filtered)) {
                  setReplyAppliedNotice(true);
                  setReplyText('');
                  setReplyOpen(false);
                }
              }}
              onRecordAndBatchVerify={(prop) => {
                const emptyChangesProposal: ChangeProposal = {
                  ...prop,
                  changes: [],
                };
                if (applyApprovedProposal(emptyChangesProposal)) {
                  setReplyText('');
                  setReplyOpen(false);
                  openBatchModal(prop.source.id, prop.source.text);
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
                      className="cursor-pointer rounded-full bg-[#DCE7D9] px-3 py-1 text-xs font-semibold text-[#1A1B1F]"
                    >
                      Fill definitive sample reply
                    </button>
                    <button
                      type="button"
                      onClick={() => setReplyText(briefSampleUncertainReplyText)}
                      className="cursor-pointer rounded-full bg-[#FFF0D9] px-3 py-1 text-xs font-semibold text-[#1A1B1F]"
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
                <p className="text-xs font-medium text-[#1A1B1F]">
                  {busyLabel ?? 'Reading client reply…'}
                </p>
              )}

              {error && (
                <p
                  role="alert"
                  className="rounded-lg bg-[#FCE4DC] px-3 py-2 text-xs font-medium text-[#BA1A1A]"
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

      {/* Priority Filter Bar */}
      <div className="br-card flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-3 sm:px-5">
        <h2 className="text-[14px] font-semibold text-[#1A1B1F]">Priority</h2>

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
                  ? { backgroundColor: '#1A1B1F', color: '#FFFFFF', borderColor: '#1A1B1F' }
                  : { backgroundColor: '#F0F0EE', color: '#43474F', borderColor: '#D4D5CF' }
                : active
                  ? {
                      backgroundColor: PRIORITY_STYLE[pill.id].bg,
                      color: PRIORITY_STYLE[pill.id].fg,
                      borderColor: PRIORITY_STYLE[pill.id].fg,
                    }
                  : {
                      backgroundColor: '#F0F0EE',
                      color: '#43474F',
                      borderColor: '#D4D5CF',
                    };

            return (
              <button
                key={pill.id}
                type="button"
                aria-pressed={active}
                onClick={() => setPriorityFilter(pill.id)}
                style={style}
                className="min-h-[38px] cursor-pointer rounded-full border px-3.5 text-xs font-semibold transition-colors"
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
          const showReason =
            item.kind === 'engine' &&
            Boolean(item.highReason) &&
            item.highReason !== 'Marked high priority manually.';

          return (
            <div
              key={item.id}
              className="br-card bg-white px-4 py-4 transition-colors hover:border-[#BFC1B9] sm:px-5"
            >
              <div className="flex items-start gap-3.5 sm:gap-4">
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
                        className="br-btn-navy text-xs"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="br-btn-outline text-xs"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <>
                      <p className="br-card-title">{item.text}</p>

                      {showReason && (
                        <p className="mt-1 text-[12.5px] text-[#43474F]">
                          {item.highReason}
                        </p>
                      )}

                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        {/* Single combined editable Priority control */}
                        <label className="sr-only" htmlFor={`prio-${item.id}`}>
                          Priority for {item.text}
                        </label>
                        <select
                          id={`prio-${item.id}`}
                          aria-label={`Priority for ${item.text}`}
                          value={item.priority}
                          onChange={(e) =>
                            handlePriorityChange(
                              item,
                              e.target.value as QuestionPriority
                            )
                          }
                          style={{
                            backgroundColor: pStyle.bg,
                            color: pStyle.fg,
                            borderColor: pStyle.border,
                          }}
                          className="min-h-[38px] cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#1A1B1F]/30"
                        >
                          <option value="high">High</option>
                          <option value="medium">Medium</option>
                          <option value="low">Low</option>
                        </select>

                        {item.kind === 'engine' && (
                          <button
                            type="button"
                            onClick={() => {
                              setExpandedAnswerId((cur) =>
                                cur === item.id ? null : item.id
                              );
                              setNoteInput('');
                            }}
                            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1 rounded-full border border-[#D4D5CF] bg-[#F0F0EE] px-3 text-xs font-semibold text-[#1A1B1F] transition-colors hover:border-[#1A1B1F] hover:bg-[#DCE7D9]/50"
                          >
                            {isAnswerOpen ? (
                              <ChevronDownIcon size={13} />
                            ) : (
                              <ChevronRightIcon size={13} />
                            )}
                            Record answer
                          </button>
                        )}

                        {item.kind === 'custom' && (
                          <span className="text-xs text-[#43474F]">
                            Added by you
                          </span>
                        )}

                        {pc && (
                          <span className="rounded-full bg-[#DCE7D9] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#1A1B1F]">
                            Pending {pc.operation.kind} · {pc.status}
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {!isEditing && (
                  <div className="flex shrink-0 items-center gap-0.5">
                    <CopyActionButton
                      text={item.text}
                      variant="icon"
                      ariaLabel={`Copy question: ${item.text}`}
                    />
                    <DropdownMenu
                      label={`More actions for ${item.text}`}
                      trigger={<MoreHorizontalIcon size={16} />}
                    >
                      {(close) => (
                        <>
                          <MenuItem
                            onClick={() => {
                              close();
                              startEdit(item.id, item.kind, item.text);
                            }}
                          >
                            <PencilIcon size={14} /> Edit question
                          </MenuItem>
                          <MenuItem
                            danger
                            onClick={() => {
                              close();
                              if (item.kind === 'engine') {
                                toggleHideDecision(item.id);
                              } else {
                                deleteCustomQuestion(item.id);
                              }
                            }}
                          >
                            <TrashIcon size={14} />
                            {item.kind === 'engine'
                              ? 'Hide from outgoing list'
                              : 'Delete question'}
                          </MenuItem>
                        </>
                      )}
                    </DropdownMenu>
                  </div>
                )}
              </div>

              {/* Optional expandable DecisionGraph / PendingChange resolution controls */}
              {item.kind === 'engine' && isAnswerOpen && (
                <div className="mt-4 border-t border-[#E4E5E0] pt-3.5">
                  {pc && pc.status === 'pending' ? (
                    (() => {
                      const diff = describePendingOperation(activeProject, pc);
                      const minSeq = highestEvidenceSequence(
                        activeProject,
                        pc.proposalEvidence
                      );
                      const newerReplies = newerReplySourcesForSequence(
                        activeProject,
                        minSeq
                      );
                      return (
                        <div className="space-y-3 rounded-xl border border-[#D4D5CF] bg-[#F0F0EE] p-4">
                          <div className="space-y-1">
                            <p className="text-xs font-semibold text-[#1A1B1F]">
                              Explicit builder verification required before applying
                            </p>
                            <div className="rounded-lg border border-[#D4D5CF] bg-white px-3 py-2 text-xs">
                              <p className="font-semibold text-[#1A1B1F]">
                                {diff.headline}
                              </p>
                              {diff.before && diff.after && (
                                <p className="mt-0.5 text-[#43474F]">
                                  <span className="line-through">{diff.before}</span>{' '}
                                  → <span className="font-semibold text-[#1A1B1F]">{diff.after}</span>
                                </p>
                              )}
                              {pc.proposalEvidence[0]?.quote && (
                                <p className="mt-1 italic text-[#43474F]">
                                  Tentative quote: “{pc.proposalEvidence[0].quote}”
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Explicit builder-verified confirmation using buildBuilderAuthorizationBinding */}
                          <form
                            className="space-y-2.5 rounded-lg border border-[#D4D5CF] bg-white p-3"
                            onSubmit={(e) => {
                              e.preventDefault();
                              setSingleAuthError(null);
                              const effectiveSourceId =
                                singleSourceId || newerReplies[0]?.id || '';
                              const effectiveSource = activeProject.sources.find(
                                (s) => s.id === effectiveSourceId
                              );
                              const quoteText =
                                singleNewReply.trim() ||
                                singleQuote.trim() ||
                                effectiveSource?.text.trim() ||
                                '';
                              const res = confirmPendingChangeDecision({
                                decisionId: item.decision.id,
                                sourceId: singleNewReply.trim()
                                  ? undefined
                                  : effectiveSourceId || undefined,
                                quote: quoteText,
                                newReplyText: singleNewReply.trim() || undefined,
                                answerText: quoteText,
                              });
                              if (!res.ok) {
                                setSingleAuthError(res.message);
                                return;
                              }
                              setSingleQuote('');
                              setSingleNewReply('');
                              setSingleSourceId('');
                              setExpandedAnswerId(null);
                            }}
                          >
                            <p className="text-xs font-semibold text-[#1A1B1F]">
                              Verify against a newer client confirmation quote
                            </p>
                            {newerReplies.length > 0 && (
                              <div className="space-y-1.5">
                                <label
                                  htmlFor={`auth-src-${item.decision.id}`}
                                  className="block text-[11px] font-medium text-[#43474F]"
                                >
                                  Select an existing newer client reply
                                </label>
                                <select
                                  id={`auth-src-${item.decision.id}`}
                                  value={singleSourceId || newerReplies[0]!.id}
                                  onChange={(e) => {
                                    const src = newerReplies.find(
                                      (s) => s.id === e.target.value
                                    );
                                    setSingleSourceId(e.target.value);
                                    if (src) setSingleQuote(src.text);
                                    setSingleNewReply('');
                                  }}
                                  className="br-input py-1.5 text-xs"
                                >
                                  {newerReplies.map((src, sIdx) => (
                                    <option key={src.id} value={src.id}>
                                      Reply {sIdx + 1}: {src.text.slice(0, 72)}
                                      {src.text.length > 72 ? '…' : ''}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  value={
                                    singleQuote ||
                                    newerReplies.find(
                                      (s) =>
                                        s.id ===
                                        (singleSourceId || newerReplies[0]!.id)
                                    )?.text ||
                                    ''
                                  }
                                  onChange={(e) => {
                                    setSingleQuote(e.target.value);
                                    setSingleNewReply('');
                                  }}
                                  placeholder="Exact verbatim confirmation phrase from the selected reply"
                                  className="br-input py-1.5 text-xs"
                                />
                              </div>
                            )}
                            <div>
                              <label
                                htmlFor={`auth-new-${item.decision.id}`}
                                className="block text-[11px] font-medium text-[#43474F]"
                              >
                                {newerReplies.length > 0
                                  ? 'Or paste a new definitive client reply'
                                  : 'Paste the definitive client reply confirming this change'}
                              </label>
                              <input
                                id={`auth-new-${item.decision.id}`}
                                value={singleNewReply}
                                onChange={(e) => setSingleNewReply(e.target.value)}
                                placeholder='e.g. "Yes, make it INR 25,000."'
                                className="br-input mt-1 py-1.5 text-xs"
                              />
                            </div>
                            {singleAuthError && (
                              <p
                                role="alert"
                                className="rounded-lg bg-[#FCE4DC] px-2.5 py-1.5 text-xs font-medium text-[#BA1A1A]"
                              >
                                {singleAuthError}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              <button
                                type="submit"
                                disabled={
                                  !singleNewReply.trim() &&
                                  newerReplies.length === 0
                                }
                                className="br-btn-navy min-h-[36px] text-xs"
                              >
                                Verify quote &amp; apply change
                              </button>
                              <button
                                type="button"
                                onClick={() => setReplyOpen(true)}
                                className="cursor-pointer text-xs font-semibold text-[#43474F] underline hover:text-[#1A1B1F]"
                              >
                                Open full reply reviewer
                              </button>
                            </div>
                          </form>

                          <div className="flex flex-wrap items-center gap-2">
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
                      );
                    })()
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
                          <span className="inline-flex items-center rounded-full bg-[#ECECE8] px-3 py-1 text-xs text-[#43474F]">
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
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-[#D4D5CF] bg-white py-3.5 text-sm font-semibold text-[#1A1B1F] transition-colors hover:border-[#1A1B1F] hover:bg-[#ECECE8]"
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
                    <span className="rounded-full bg-[#ECECE8] px-2 py-0.5 font-medium">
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
              className="br-card flex flex-wrap items-center justify-between gap-2 bg-[#ECECE8] px-5 py-3 text-sm text-[#43474F]"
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
              className="cursor-pointer font-semibold text-[#1A1B1F] underline"
            >
              Restore “{d.title}”
            </button>
          ))}
        </div>
      )}

      {/* Atomic Multi-Decision Batch Verification Modal (applyAuthorizedBatch) */}
      <ModalDialog
        open={batchOpen}
        title="Verify deferred scope changes"
        description="Inspect the exact client quotation beside each proposed diff and tick only the deferred changes explicitly confirmed by the client."
        onClose={() => setBatchOpen(false)}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setBatchError(null);
            const res = applyPendingChangesBatch({
              decisionIds: batchSelectedIds,
              sourceId: batchNewReply.trim() ? undefined : batchSourceId || undefined,
              quote: batchNewReply.trim() || batchQuote.trim(),
              newReplyText: batchNewReply.trim() || undefined,
            });
            if (!res.ok) {
              setBatchError(res.message);
              return;
            }
            setBatchOpen(false);
            setReplyAppliedNotice(true);
          }}
        >
          {activeProject.sources.filter((s) => s.kind === 'reply').length > 0 && (
            <div className="space-y-1.5">
              <label
                htmlFor="batch-reply-source"
                className="block text-xs font-semibold text-[#1A1B1F]"
              >
                Client reply source
              </label>
              <select
                id="batch-reply-source"
                value={batchSourceId}
                onChange={(e) => {
                  const src = activeProject.sources.find(
                    (s) => s.id === e.target.value
                  );
                  setBatchSourceId(e.target.value);
                  if (src) setBatchQuote(src.text);
                  setBatchNewReply('');
                }}
                className="br-input text-xs"
              >
                <option value="">— Select a recorded client reply —</option>
                {activeProject.sources
                  .filter((s) => s.kind === 'reply')
                  .map((src, idx) => (
                    <option key={src.id} value={src.id}>
                      Client reply {idx + 1}: {src.text.slice(0, 68)}
                      {src.text.length > 68 ? '…' : ''}
                    </option>
                  ))}
              </select>
              <input
                value={batchQuote}
                onChange={(e) => {
                  setBatchQuote(e.target.value);
                  setBatchNewReply('');
                }}
                placeholder="Exact verbatim quote from the selected reply"
                className="br-input text-xs"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="batch-new-reply"
              className="block text-xs font-semibold text-[#1A1B1F]"
            >
              Or paste a new client confirmation reply
            </label>
            <textarea
              id="batch-new-reply"
              rows={2}
              value={batchNewReply}
              onChange={(e) => setBatchNewReply(e.target.value)}
              placeholder='e.g. "Yes, approve both changes."'
              className="br-input mt-1 resize-y text-xs"
            />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#1A1B1F]">
              Select deferred changes to authorize ({batchSelectedIds.length} selected)
            </p>
            <ul className="max-h-56 space-y-2 overflow-y-auto">
              {openPendingDecisions.map((dec) => {
                const pc = dec.pendingChange!;
                const diff = describePendingOperation(activeProject, pc);
                const checked = batchSelectedIds.includes(dec.id);
                return (
                  <li
                    key={dec.id}
                    className="rounded-xl border border-[#D4D5CF] bg-[#F0F0EE] p-3 text-xs"
                  >
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setBatchSelectedIds((prev) =>
                            prev.includes(dec.id)
                              ? prev.filter((id) => id !== dec.id)
                              : [...prev, dec.id]
                          )
                        }
                        className="mt-0.5 h-4 w-4 accent-[#1A1B1F]"
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="font-semibold text-[#1A1B1F]">
                          {diff.headline}
                        </p>
                        {diff.before && diff.after && (
                          <p className="text-[#43474F]">
                            <span className="line-through">{diff.before}</span>{' '}
                            → <span className="font-semibold text-[#1A1B1F]">{diff.after}</span>
                          </p>
                        )}
                        {pc.proposalEvidence[0]?.quote && (
                          <p className="italic text-[#43474F]">
                            Original proposal: “{pc.proposalEvidence[0].quote}”
                          </p>
                        )}
                      </div>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>

          {batchError && (
            <p
              role="alert"
              className="rounded-lg bg-[#FCE4DC] px-3 py-2 text-xs font-medium text-[#BA1A1A]"
            >
              {batchError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setBatchOpen(false)}
              className="br-btn-outline"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                batchSelectedIds.length === 0 ||
                (!batchNewReply.trim() && !batchSourceId)
              }
              className="br-btn-navy"
            >
              Authorize &amp; apply {batchSelectedIds.length}{' '}
              {batchSelectedIds.length === 1 ? 'change' : 'changes'}
            </button>
          </div>
        </form>
      </ModalDialog>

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
              Priority
            </label>
            <select
              id="new-q-priority"
              value={newQPriority}
              onChange={(e) =>
                setNewQPriority(e.target.value as QuestionPriority)
              }
              className="br-input"
            >
              <option value="high">High (blocks planning or quote)</option>
              <option value="medium">Medium (shapes scope or design)</option>
              <option value="low">Low (non-critical detail)</option>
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
  openPendingCount,
  onApply,
  onRecordAndBatchVerify,
  onDiscard,
}: {
  proposal: ChangeProposal;
  openPendingCount: number;
  onApply: (approved: ChangeProposal) => void;
  onRecordAndBatchVerify: (proposal: ChangeProposal) => void;
  onDiscard: () => void;
}) {
  const { activeProject } = useWorkspaceContext();
  const rows = activeProject ? groupProposalChanges(activeProject, proposal) : [];
  // Require explicit opt-in tick for deferred pendingChange acceptances so
  // unrelated affirmative replies are never auto-applied without verification.
  const [skippedKeys, setSkippedKeys] = useState<string[]>(() =>
    rows.filter((r) => r.requiresBuilderVerification).map((r) => r.key)
  );

  if (!activeProject) return null;

  const selectedRows = rows.filter((r) => !skippedKeys.includes(r.key));
  const setAsideFlags = proposal.reviewFlags.filter(
    (f) => f.itemId === null || f.kind === 'authorization-hold'
  );
  const hasAuthHold = proposal.reviewFlags.some(
    (f) => f.kind === 'authorization-hold'
  );

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-bold text-[#1A1B1F]">
          {rows.length > 0
            ? 'Review proposed changes from client reply'
            : hasAuthHold
              ? 'Reply held for explicit builder verification'
              : 'No verified changes found in this reply'}
        </h2>
        <p className="text-xs text-[#43474F]">
          {rows.some((r) => r.requiresBuilderVerification)
            ? 'Deferred scope changes start unticked. Compare the exact client quote against each proposed diff before ticking to authorize.'
            : 'Tick the changes you approve. Unticked items will not modify your project brief.'}
        </p>
      </div>

      <ul className="space-y-2.5">
        {rows.map((row) => {
          const checked = !skippedKeys.includes(row.key);
          const badgeBg =
            row.tone === 'confirmed'
              ? 'bg-[#E2ECE0] text-[#128770]'
              : row.tone === 'unclear'
                ? 'bg-[#FFF0D9] text-[#1A1B1F]'
                : row.tone === 'missing'
                  ? 'bg-[#FCE4DC] text-[#BA1A1A]'
                  : 'bg-[#ECECE8] text-[#43474F]';

          return (
            <li
              key={row.key}
              className={`rounded-xl border p-4 ${
                row.requiresBuilderVerification
                  ? 'border-[#1A1B1F]/30 bg-[#FFF0D9]/45'
                  : 'border-[#D4D5CF] bg-[#F0F0EE]'
              }`}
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
                  className="mt-1 h-4 w-4 accent-[#1A1B1F]"
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <span
                    className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badgeBg}`}
                  >
                    {row.label}
                  </span>
                  {row.before && (
                    <p className="text-xs text-[#43474F] line-through">
                      Current: {row.before}
                    </p>
                  )}
                  <p className="text-sm font-bold text-[#1A1B1F]">{row.title}</p>
                  {row.detail && (
                    <p className="text-xs font-medium text-[#1A1B1F]">
                      {row.detail}
                    </p>
                  )}
                  {row.evidence[0] && (
                    <p className="rounded-lg border border-[#D4D5CF] bg-white px-3 py-2 text-xs text-[#1A1B1F]">
                      <span className="font-semibold not-italic text-[#43474F]">
                        Client quote:{' '}
                      </span>
                      <span className="italic">“{row.evidence[0].quote}”</span>
                    </p>
                  )}
                </div>
              </label>
            </li>
          );
        })}
      </ul>

      {setAsideFlags.length > 0 && (
        <div className="rounded-xl border border-[#BA1A1A]/30 bg-[#FCE4DC]/55 p-3.5 text-xs text-[#1A1B1F]">
          <p className="font-semibold text-[#BA1A1A]">
            {hasAuthHold
              ? 'Authorization hold (requires explicit verification):'
              : 'Set aside / flagged:'}
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {setAsideFlags.map((f) => (
              <li key={f.id}>{f.reason}</li>
            ))}
          </ul>
          {proposal.source.text && (
            <p className="mt-2 rounded-lg border border-[#D4D5CF] bg-white px-3 py-1.5 italic text-[#1A1B1F]">
              Client reply: “{proposal.source.text}”
            </p>
          )}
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
        {hasAuthHold && openPendingCount > 0 && (
          <button
            type="button"
            onClick={() => onRecordAndBatchVerify(proposal)}
            className="br-btn-sky text-xs"
          >
            Record reply &amp; verify pending changes
          </button>
        )}
        <button type="button" onClick={onDiscard} className="br-btn-outline">
          Discard proposal
        </button>
      </div>
    </div>
  );
}
