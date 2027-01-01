'use client';

import { useState } from 'react';
import type { Decision, Item } from '@/lib/contracts';
import {
  removeItem,
  updateItemManually,
  updateRecommendationStatus,
} from '@/lib/engine';
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CalendarIcon,
  CheckCircleIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  GridIcon,
  HelpCircleIcon,
  LinkIcon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  PackageIcon,
  PencilIcon,
  TrashIcon,
  UsersIcon,
  WalletIcon,
} from './icons';
import { DropdownMenu, MenuItem, ModalDialog } from './primitives';
import {
  addedSuggestions,
  classifyDecisionType,
  classifyRequirementType,
  confirmedItems,
  excludedItems,
  explainAmbiguity,
  hasVerifiedSourceLink,
  itemColumnKind,
  missingDecisions,
  openPendingChangeForItem,
  openReviewFlags,
  pendingChangeDecisions,
  suggestionGuidanceForMissing,
  suggestions,
  unclearItems,
  type RequirementType,
} from './selectors';
import { SourceHighlighter } from './SourceHighlighter';
import { useWorkspaceContext, type EngineCommand } from './WorkspaceContext';

type CarouselCategory = 'confirmed' | 'unclear' | 'missing';

const CAROUSEL_RING: CarouselCategory[] = ['unclear', 'confirmed', 'missing'];

const CATEGORY_META: Record<
  CarouselCategory,
  {
    label: string;
    heading: string;
    bg: string;
    activeBorder: string;
    iconColor: string;
  }
> = {
  confirmed: {
    label: 'Confirmed',
    heading: 'Confirmed',
    bg: '#E3ECDF',
    activeBorder: '#128770',
    iconColor: '#128770',
  },
  unclear: {
    label: 'Unclear',
    heading: 'Unclear',
    bg: '#F4EAD5',
    activeBorder: '#D9930F',
    iconColor: '#B57400',
  },
  missing: {
    label: 'Missing',
    heading: 'Missing',
    bg: '#F0DEDB',
    activeBorder: '#BA1A1A',
    iconColor: '#BA1A1A',
  },
};

const TYPE_STYLE: Record<
  RequirementType,
  { bg: string; fg: string; Icon: typeof PackageIcon }
> = {
  Deliverable: { bg: '#E8ECFD', fg: '#002555', Icon: PackageIcon },
  Feature: { bg: '#E3ECDF', fg: '#128770', Icon: GridIcon },
  Constraint: { bg: '#FBF1DC', fg: '#9A6300', Icon: WalletIcon },
  Date: { bg: '#ECE9FD', fg: '#5B4AD6', Icon: CalendarIcon },
  Responsibility: { bg: '#F9E6E4', fg: '#A83232', Icon: UsersIcon },
};

export function RequirementAnalysisSection() {
  const { activeProject, activeMeta, runCommands, setSection } =
    useWorkspaceContext();

  const [selectedCategory, setSelectedCategory] =
    useState<CarouselCategory>('confirmed');
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [showAdditional, setShowAdditional] = useState(false);
  const [showDeferredDetails, setShowDeferredDetails] = useState(false);

  if (!activeProject || !activeMeta) return null;

  const confirmed = confirmedItems(activeProject);
  const unclear = unclearItems(activeProject);
  const missing = missingDecisions(activeProject);
  const excluded = excludedItems(activeProject);
  const pendingRecs = suggestions(activeProject);
  const acceptedRecs = addedSuggestions(activeProject);
  const deferredChanges = pendingChangeDecisions(activeProject);
  const openFlags = openReviewFlags(activeProject);
  const pendingConfirmed = confirmed.filter((i) => i.reviewStatus === 'pending');

  const counts: Record<CarouselCategory, number> = {
    confirmed: confirmed.length,
    unclear: unclear.length,
    missing: missing.length,
  };

  // Keep selected category centered between the other two options
  const centerIdx = CAROUSEL_RING.indexOf(selectedCategory);
  const orderedSlots: CarouselCategory[] = [
    CAROUSEL_RING[(centerIdx + 2) % 3]!,
    selectedCategory,
    CAROUSEL_RING[(centerIdx + 1) % 3]!,
  ];

  function rotate(delta: -1 | 1) {
    const nextIdx = (centerIdx + delta + 3) % 3;
    setSelectedCategory(CAROUSEL_RING[nextIdx]!);
  }

  function focusCardFromHighlight(itemId: string) {
    const item = activeProject?.items.find((i) => i.id === itemId);
    if (item && activeProject) {
      const kind = itemColumnKind(activeProject, item);
      if (kind === 'confirmed' || kind === 'unclear') {
        setSelectedCategory(kind);
      }
    }
    setActiveItemId(itemId);
    requestAnimationFrame(() => {
      document
        .getElementById(`req-card-${itemId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function focusSourceFromCard(itemId: string) {
    setActiveItemId(itemId);
    requestAnimationFrame(() => {
      document
        .getElementById('br-source-request-top')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function openEditModal(item: Item) {
    setEditingItem(item);
    setEditTitle(item.title);
    setEditDesc(item.description);
  }

  const activeMetaCfg = CATEGORY_META[selectedCategory];
  const activeCount = counts[selectedCategory];

  return (
    <section className="br-fade-in mx-auto max-w-5xl space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="br-section-title">Requirement analysis</h1>
          <p className="br-support mt-1">
            Inspect extracted requirements backed by exact client wording.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pendingConfirmed.length > 0 && (
            <button
              type="button"
              onClick={() =>
                runCommands(
                  ...pendingConfirmed.map(
                    (item): EngineCommand => (ctx) =>
                      updateItemManually({
                        ...ctx,
                        itemId: item.id,
                        patch: { reviewStatus: 'reviewed' },
                      })
                  )
                )
              }
              className="br-btn-outline"
            >
              <CheckIcon size={15} className="text-[#128770]" />
              Review {pendingConfirmed.length} quoted
            </button>
          )}
          <button
            type="button"
            onClick={() => setSection('questions')}
            className="br-btn-navy br-btn-pill-navy"
          >
            Questions (
            {activeProject.decisions.filter((d) => d.status === 'open').length})
          </button>
        </div>
      </div>

      {/* Original request (always visible above carousel selector) */}
      <div id="br-source-request-top" className="space-y-3">
        {activeProject.sources.map((src, idx) => (
          <SourceHighlighter
            key={src.id}
            project={activeProject}
            source={src}
            heading={
              src.kind === 'initial'
                ? 'Original request'
                : `Client reply ${idx}`
            }
            activeItemId={activeItemId}
            onSelectItem={focusCardFromHighlight}
          />
        ))}
      </div>

      {/* Compact Deferred PendingChange Summary (ClarifyLoop contract update) */}
      {(() => {
        const activeDeferred = deferredChanges.filter(
          (d) =>
            d.pendingChange?.status === 'pending' ||
            d.pendingChange?.status === 'invalidated'
        );
        if (activeDeferred.length === 0) return null;
        return (
          <div className="br-card border-[#E5A114]/60 bg-[#F4EAD5]/55 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-[#1A1B1F]">
                  {activeDeferred.length === 1
                    ? '1 deferred scope change needs confirmation.'
                    : `${activeDeferred.length} deferred scope changes need confirmation.`}
                </p>
                <p className="mt-0.5 text-[12.5px] text-[#43474F]">
                  Uncertain client wording is held separate until confirmed by a clear reply.
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowDeferredDetails((v) => !v)}
                  className="inline-flex min-h-[40px] cursor-pointer items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-[#1A1B1F] hover:bg-white/70"
                >
                  {showDeferredDetails ? (
                    <ChevronDownIcon size={13} />
                  ) : (
                    <ChevronRightIcon size={13} />
                  )}
                  Details ({activeDeferred.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSection('questions')}
                  className="br-btn-navy br-btn-pill-navy text-xs"
                >
                  <MessageSquareIcon size={14} />
                  View questions
                </button>
              </div>
            </div>

            {showDeferredDetails && (
              <ul className="mt-3 space-y-2 border-t border-[#DDD9CE] pt-3">
                {activeDeferred.map((dec) => {
                  const pc = dec.pendingChange!;
                  const target = activeProject.items.find(
                    (i) => i.id === pc.targetItemId
                  );
                  const badgeClass =
                    pc.status === 'invalidated'
                      ? 'bg-[#F0DEDB] text-[#BA1A1A]'
                      : 'bg-[#D8E2FE] text-[#002555]';
                  return (
                    <li
                      key={dec.id}
                      className="rounded-xl border border-[#DDD9CE] bg-white px-4 py-2.5 text-[13px]"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${badgeClass}`}
                        >
                          {pc.status}
                        </span>
                        <span className="font-semibold text-[#1A1B1F]">
                          {pc.operation.kind === 'supersede'
                            ? `Proposed removal of "${target?.title ?? pc.targetItemId}"`
                            : `Proposed revision to "${target?.title ?? pc.targetItemId}" → "${pc.operation.next.title ?? 'updated wording'}"`}
                        </span>
                      </div>
                      {pc.proposalEvidence[0]?.quote && (
                        <p className="mt-1 text-xs italic text-[#43474F]">
                          Proposal quote: “{pc.proposalEvidence[0].quote}”
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })()}

      {/* Compact Horizontal Carousel Category Selector matching approved reference */}
      <div
        role="region"
        aria-label="Requirement category selector"
        className="flex items-center justify-center gap-2 sm:gap-3.5"
      >
        <button
          type="button"
          aria-label="Previous requirement category"
          onClick={() => rotate(-1)}
          className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#DDD9CE] bg-white text-[#1A1B1F] shadow-xs transition-colors hover:border-[#002555] hover:bg-[#F7F5F0]"
        >
          <ChevronLeftIcon size={18} />
        </button>

        <div
          role="tablist"
          aria-label="Requirement categories"
          className="grid flex-1 grid-cols-3 items-center gap-1.5 sm:gap-3"
        >
          {orderedSlots.map((cat) => {
            const cfg = CATEGORY_META[cat];
            const selected = cat === selectedCategory;
            const count = counts[cat];
            const Icon =
              cat === 'confirmed'
                ? CheckCircleIcon
                : cat === 'unclear'
                  ? HelpCircleIcon
                  : AlertCircleIcon;

            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={selected}
                data-selected={selected}
                onClick={() => setSelectedCategory(cat)}
                style={{
                  backgroundColor: cfg.bg,
                  borderColor: selected ? cfg.activeBorder : 'transparent',
                }}
                className={`br-carousel-pill flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 px-2.5 py-2.5 text-left sm:gap-2.5 sm:px-5 sm:py-3.5 ${
                  selected ? 'min-h-[64px] sm:min-h-[68px]' : 'min-h-[56px]'
                }`}
              >
                <Icon
                  size={selected ? 20 : 18}
                  style={{ color: cfg.iconColor }}
                  className="hidden shrink-0 sm:inline-block"
                />
                <div className="min-w-0 text-center sm:text-left">
                  <p
                    className={`truncate font-semibold leading-tight text-[#1A1B1F] ${
                      selected ? 'text-[14px] sm:text-[15.5px]' : 'text-[13px] sm:text-[14px]'
                    }`}
                  >
                    {cfg.label}
                  </p>
                  <p className="text-[12px] font-medium text-[#43474F]">
                    {count} {count === 1 ? 'item' : 'items'}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-label="Next requirement category"
          onClick={() => rotate(1)}
          className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#DDD9CE] bg-white text-[#1A1B1F] shadow-xs transition-colors hover:border-[#002555] hover:bg-[#F7F5F0]"
        >
          <ChevronRightIcon size={18} />
        </button>
      </div>

      {/* Selected Category Panel — Displays ONLY the selected category */}
      <div
        role="tabpanel"
        aria-label={activeMetaCfg.heading}
        className="br-fade-in space-y-3"
      >
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="br-sub-heading">
            {activeMetaCfg.heading}
          </h2>
          <span className="br-support font-medium">
            {activeCount} {activeCount === 1 ? 'item' : 'items'}
          </span>
        </div>

        {/* CONFIRMED — Horizontal Cards with 5 Official Requirement Types */}
        {selectedCategory === 'confirmed' && (
          <div className="space-y-3">
            {confirmed.map((item) => {
              const reqType = classifyRequirementType(item);
              const badge = TYPE_STYLE[reqType];
              const TypeIcon = badge.Icon;
              const quote = item.evidence.at(-1)?.quote;
              const sourceVerified = hasVerifiedSourceLink(activeProject, item);
              const isSelected = activeItemId === item.id;
              const pendingDec = openPendingChangeForItem(
                activeProject,
                item.id
              );

              return (
                <article
                  key={item.id}
                  id={`req-card-${item.id}`}
                  onClick={() => focusSourceFromCard(item.id)}
                  className={`br-card flex cursor-pointer items-center gap-3.5 bg-white px-4 py-4 transition-[border-color,box-shadow] sm:gap-4 sm:px-5 ${
                    isSelected
                      ? 'border-[#002555] ring-2 ring-[#D8E2FE]'
                      : 'hover:border-[#C5BFB2]'
                  }`}
                >
                  {/* Pastel Requirement Type Icon */}
                  <div
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: badge.bg, color: badge.fg }}
                  >
                    <TypeIcon size={20} />
                  </div>

                  {/* Content */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[12.5px] font-medium text-[#43474F]">
                        {reqType}
                      </span>
                      {sourceVerified && (
                        <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[#128770]">
                          <LinkIcon size={12} />
                          Linked to source
                        </span>
                      )}
                      {item.reviewStatus === 'pending' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            runCommands((ctx) =>
                              updateItemManually({
                                ...ctx,
                                itemId: item.id,
                                patch: { reviewStatus: 'reviewed' },
                              })
                            );
                          }}
                          className="cursor-pointer rounded-full bg-[#D8E2FE] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#002555] hover:bg-[#c6d6fd]"
                        >
                          Needs review · Approve
                        </button>
                      )}
                      {item.provenance === 'builder-edited' && (
                        <span className="rounded-full bg-[#F7F5F0] px-2.5 py-0.5 text-[11.5px] font-medium text-[#43474F]">
                          Builder-edited
                        </span>
                      )}
                      {pendingDec && (
                        <span className="rounded-full bg-[#F4EAD5] px-2.5 py-0.5 text-[11.5px] font-semibold text-[#1A1B1F]">
                          Pending revision
                        </span>
                      )}
                    </div>

                    <h3 className="br-card-title mt-0.5">
                      {item.title}
                    </h3>

                    {quote && (
                      <p className="mt-1 text-[13px] text-[#43474F]">
                        Original phrase:{' '}
                        <span className="italic text-[#1A1B1F]">“{quote}”</span>
                      </p>
                    )}
                  </div>

                  {/* Right: Confirmation Indicator + Compact Action Menu */}
                  <div className="flex shrink-0 items-center gap-1">
                    {item.reviewStatus === 'reviewed' ? (
                      <span
                        title="Confirmed & reviewed"
                        className="inline-flex h-10 w-10 items-center justify-center text-[#128770]"
                      >
                        <CheckCircleIcon size={20} />
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Approve ${item.title}`}
                        title="Approve quoted requirement"
                        onClick={(e) => {
                          e.stopPropagation();
                          runCommands((ctx) =>
                            updateItemManually({
                              ...ctx,
                              itemId: item.id,
                              patch: { reviewStatus: 'reviewed' },
                            })
                          );
                        }}
                        className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-[#43474F]/60 hover:bg-[#E3ECDF] hover:text-[#128770]"
                      >
                        <CheckCircleIcon size={20} />
                      </button>
                    )}

                    <DropdownMenu
                      label={`Actions for ${item.title}`}
                      trigger={<MoreHorizontalIcon size={16} />}
                    >
                      {(close) => (
                        <>
                          {item.reviewStatus === 'pending' && (
                            <MenuItem
                              onClick={() => {
                                close();
                                runCommands((ctx) =>
                                  updateItemManually({
                                    ...ctx,
                                    itemId: item.id,
                                    patch: { reviewStatus: 'reviewed' },
                                  })
                                );
                              }}
                            >
                              <CheckIcon size={14} className="text-[#128770]" />
                              Mark reviewed
                            </MenuItem>
                          )}
                          <MenuItem
                            onClick={() => {
                              close();
                              openEditModal(item);
                            }}
                          >
                            <PencilIcon size={14} /> Edit requirement
                          </MenuItem>
                          <MenuItem
                            danger
                            onClick={() => {
                              close();
                              runCommands((ctx) =>
                                removeItem({ ...ctx, itemId: item.id })
                              );
                            }}
                          >
                            <TrashIcon size={14} /> Remove from scope
                          </MenuItem>
                        </>
                      )}
                    </DropdownMenu>
                  </div>
                </article>
              );
            })}

            {confirmed.length === 0 && (
              <div className="br-card bg-white p-6 text-center text-sm text-[#43474F]">
                No explicitly confirmed requirements found in this request yet.
              </div>
            )}
          </div>
        )}

        {/* UNCLEAR — Soft Amber Horizontal Cards with Ambiguity Explanation */}
        {selectedCategory === 'unclear' && (
          <div className="space-y-3">
            {unclear.map((item) => {
              const reqType = classifyRequirementType(item);
              const quote = item.evidence.at(-1)?.quote;
              const sourceVerified = hasVerifiedSourceLink(activeProject, item);
              const isSelected = activeItemId === item.id;
              const reason = explainAmbiguity(item);

              return (
                <article
                  key={item.id}
                  id={`req-card-${item.id}`}
                  onClick={() => focusSourceFromCard(item.id)}
                  className={`br-card flex cursor-pointer items-start gap-3.5 bg-white px-4 py-4 transition-[border-color,box-shadow] sm:gap-4 sm:px-5 ${
                    isSelected
                      ? 'border-[#002555] ring-2 ring-[#D8E2FE]'
                      : 'hover:border-[#D9930F]/60'
                  }`}
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F4EAD5] text-[#9A6300]">
                    <HelpCircleIcon size={20} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[12.5px] font-medium text-[#9A6300]">
                        {reqType}
                      </span>
                      {sourceVerified && (
                        <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[#9A6300]">
                          <LinkIcon size={12} />
                          Linked to source
                        </span>
                      )}
                    </div>
                    <h3 className="br-card-title mt-0.5">
                      {item.title}
                    </h3>
                    {quote && (
                      <p className="mt-1 text-[13px] text-[#43474F]">
                        Original phrase:{' '}
                        <span className="italic text-[#1A1B1F]">“{quote}”</span>
                      </p>
                    )}
                    <p className="mt-1.5 text-[13px] leading-relaxed text-[#43474F]">
                      {reason}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <DropdownMenu
                      label={`Actions for ${item.title}`}
                      trigger={<MoreHorizontalIcon size={16} />}
                    >
                      {(close) => (
                        <>
                          {item.evidence.length > 0 && (
                            <MenuItem
                              onClick={() => {
                                close();
                                runCommands((ctx) =>
                                  updateItemManually({
                                    ...ctx,
                                    itemId: item.id,
                                    patch: {
                                      commitment: 'confirmed',
                                      reviewStatus: 'reviewed',
                                    },
                                  })
                                );
                              }}
                            >
                              <CheckIcon size={14} className="text-[#128770]" />
                              Mark confirmed (has quote)
                            </MenuItem>
                          )}
                          {item.reviewStatus === 'pending' && (
                            <MenuItem
                              onClick={() => {
                                close();
                                runCommands((ctx) =>
                                  updateItemManually({
                                    ...ctx,
                                    itemId: item.id,
                                    patch: { reviewStatus: 'reviewed' },
                                  })
                                );
                              }}
                            >
                              Keep as unclear (reviewed)
                            </MenuItem>
                          )}
                          <MenuItem
                            onClick={() => {
                              close();
                              openEditModal(item);
                            }}
                          >
                            <PencilIcon size={14} /> Edit requirement
                          </MenuItem>
                          <MenuItem
                            danger
                            onClick={() => {
                              close();
                              runCommands((ctx) =>
                                removeItem({ ...ctx, itemId: item.id })
                              );
                            }}
                          >
                            <TrashIcon size={14} /> Remove from scope
                          </MenuItem>
                        </>
                      )}
                    </DropdownMenu>
                  </div>
                </article>
              );
            })}

            {unclear.length === 0 && (
              <div className="br-card bg-white p-6 text-center text-sm text-[#43474F]">
                No ambiguous or tentative phrasing detected.
              </div>
            )}
          </div>
        )}

        {/* MISSING — Soft Dusty Rose Horizontal Cards with Suggestion ONLY */}
        {selectedCategory === 'missing' && (
          <div className="space-y-3">
            {missing.map((dec: Decision) => {
              const decType = classifyDecisionType(dec);
              return (
                <article
                  key={dec.id}
                  className="br-card flex items-start gap-3.5 bg-white px-4 py-4 sm:gap-4 sm:px-5"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F0DEDB] text-[#BA1A1A]">
                    <AlertCircleIcon size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="text-[12.5px] font-medium text-[#BA1A1A]">
                      {decType}
                    </span>
                    <h3 className="br-card-title mt-0.5">
                      {dec.title}
                    </h3>
                    <p className="mt-1 text-[13px] text-[#43474F]">
                      <span className="font-semibold text-[#1A1B1F]">
                        Suggestion:{' '}
                      </span>
                      {suggestionGuidanceForMissing(dec)}
                    </p>
                  </div>
                </article>
              );
            })}

            {missing.length === 0 && (
              <div className="br-card bg-white p-6 text-center text-sm text-[#128770]">
                No missing decisions detected.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Collapsible Secondary Scope Panel: Excluded, Suggestions & Review Flags */}
      {(excluded.length > 0 ||
        pendingRecs.length > 0 ||
        acceptedRecs.length > 0 ||
        openFlags.length > 0) && (
        <div className="br-card bg-white p-5">
          <button
            type="button"
            onClick={() => setShowAdditional((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between gap-3 text-left"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-[#1A1B1F]">
                Additional scope signals
              </span>
              <span className="rounded-full bg-[#F7F5F0] px-2.5 py-0.5 text-xs font-medium text-[#43474F]">
                Excluded ({excluded.length}) · Suggestions (
                {pendingRecs.length + acceptedRecs.length}) · Flags (
                {openFlags.length})
              </span>
            </div>
            {showAdditional ? (
              <ChevronDownIcon size={16} />
            ) : (
              <ChevronRightIcon size={16} />
            )}
          </button>

          {showAdditional && (
            <div className="mt-4 grid gap-4 border-t border-[#ECE9E0] pt-4 md:grid-cols-3">
              {/* Excluded */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#43474F]">
                  Excluded by client ({excluded.length})
                </h3>
                {excluded.length === 0 ? (
                  <p className="text-xs text-[#43474F]">None noted.</p>
                ) : (
                  excluded.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[#DDD9CE] bg-[#FAF9FE] p-3"
                    >
                      <p className="text-sm font-semibold text-[#1A1B1F]">
                        {item.title}
                      </p>
                      {item.evidence[0] && (
                        <p className="mt-1 text-xs italic text-[#43474F]">
                          “{item.evidence[0].quote}”
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>

              {/* AI Suggestions — kept separate from client commitments */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#43474F]">
                  Suggested ideas (not client-asked)
                </h3>
                {[...pendingRecs, ...acceptedRecs].length === 0 ? (
                  <p className="text-xs text-[#43474F]">No suggestions.</p>
                ) : (
                  [...pendingRecs, ...acceptedRecs].map((rec) => (
                    <div
                      key={rec.id}
                      className="rounded-xl border border-[#DDD9CE] bg-[#FAF9FE] p-3"
                    >
                      <p className="text-sm font-semibold text-[#1A1B1F]">
                        {rec.title}
                      </p>
                      <p className="mt-1 text-xs text-[#43474F]">
                        {rec.description}
                      </p>
                      <div className="mt-2.5 flex items-center gap-2">
                        {rec.status === 'pending' ? (
                          <button
                            type="button"
                            onClick={() =>
                              runCommands((ctx) =>
                                updateRecommendationStatus({
                                  ...ctx,
                                  recommendationId: rec.id,
                                  status: 'accepted',
                                })
                              )
                            }
                            className="cursor-pointer rounded-lg bg-[#D8E2FE] px-2.5 py-1 text-xs font-semibold text-[#002555]"
                          >
                            Note for proposal
                          </button>
                        ) : (
                          <span className="rounded-full bg-[#E3ECDF] px-2 py-0.5 text-[11px] font-semibold text-[#128770]">
                            Noted (builder idea)
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            runCommands((ctx) =>
                              updateRecommendationStatus({
                                ...ctx,
                                recommendationId: rec.id,
                                status: 'dismissed',
                              })
                            )
                          }
                          className="cursor-pointer text-xs font-medium text-[#43474F] hover:text-[#BA1A1A]"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Open Review Flags */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#BA1A1A]">
                  Verification flags ({openFlags.length})
                </h3>
                {openFlags.length === 0 ? (
                  <p className="text-xs text-[#43474F]">
                    All quotes verified cleanly.
                  </p>
                ) : (
                  openFlags.map((flag) => (
                    <div
                      key={flag.id}
                      className="flex items-start gap-2 rounded-xl border border-[#BA1A1A]/25 bg-[#F0DEDB]/45 p-3 text-xs text-[#1A1B1F]"
                    >
                      <AlertTriangleIcon
                        size={14}
                        className="mt-0.5 shrink-0 text-[#BA1A1A]"
                      />
                      <span>{flag.reason}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Edit Requirement Modal */}
      <ModalDialog
        open={Boolean(editingItem)}
        title="Edit requirement"
        description="Editing wording marks this item as builder-edited so it is clearly distinguished from verbatim client quotes in the compiled checklist."
        onClose={() => setEditingItem(null)}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!editingItem || !editTitle.trim()) return;
            runCommands((ctx) =>
              updateItemManually({
                ...ctx,
                itemId: editingItem.id,
                patch: {
                  title: editTitle.trim(),
                  description: editDesc,
                },
              })
            );
            setEditingItem(null);
          }}
        >
          <div>
            <label
              htmlFor="edit-req-title"
              className="mb-1 block text-sm font-semibold text-[#1A1B1F]"
            >
              Title
            </label>
            <input
              id="edit-req-title"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="br-input"
            />
          </div>
          <div>
            <label
              htmlFor="edit-req-desc"
              className="mb-1 block text-sm font-semibold text-[#1A1B1F]"
            >
              Notes / context
            </label>
            <textarea
              id="edit-req-desc"
              rows={3}
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className="br-input resize-y"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingItem(null)}
              className="br-btn-outline"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!editTitle.trim()}
              className="br-btn-navy"
            >
              Save changes
            </button>
          </div>
        </form>
      </ModalDialog>
    </section>
  );
}
