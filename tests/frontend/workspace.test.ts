import { describe, expect, it } from 'vitest';
import type { StorageAdapter } from '@/lib/storage';
import {
  applyProposal,
  buildProposalFromReply,
  createProjectState,
  removeItem,
  reopenDecision,
  resolveDecision,
} from '@/lib/engine';
import {
  briefSampleReplyDraft,
  briefSampleReplyText,
  briefSampleState,
  briefSampleText,
  briefSampleUncertainReplyText,
  exampleReplySource,
} from '@/features/workspace/example';
import {
  deleteProjectState,
  listAllSavedProjects,
  saveProjectState,
} from '@/features/workspace/persistence';
import {
  buildChecklistCopyText,
  buildFilteredProposal,
  buildHighlightSegments,
  buildStructuredBrief,
  classifyRequirementType,
  computeReadiness,
  confirmedItems,
  explainAmbiguity,
  formatStateChangeLabel,
  groupProposalChanges,
  hasVerifiedSourceLink,
  highPriorityReason,
  highlightsForSource,
  itemColumnKind,
  missingDecisions,
  orderedChecklistRows,
  resolveDecisionPriority,
  resolvedSpecifications,
  suggestionGuidanceForMissing,
  summarizeWarnings,
  supersededItems,
  unclearItems,
} from '@/features/workspace/selectors';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
    key: (index) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
  };
}

describe('BriefReady frontend selectors & source highlighting', () => {
  it('highlights exact confirmed and unclear phrases without inventing missing highlights', () => {
    const project = briefSampleState('proj-highlight-test');
    const source = project.sources[0]!;
    expect(source.text).toBe(briefSampleText);

    const spans = highlightsForSource(project, source);
    const segments = buildHighlightSegments(source.text, spans);

    // Reconstructed text must match original request verbatim, character for character
    expect(segments.map((s) => s.text).join('')).toBe(briefSampleText);

    const confirmedTexts = segments
      .filter((s) => s.highlight?.kind === 'confirmed')
      .map((s) => s.text);
    const unclearTexts = segments
      .filter((s) => s.highlight?.kind === 'unclear')
      .map((s) => s.text);

    expect(confirmedTexts).toEqual([
      'restaurant website',
      'product catalogue',
      'contact form',
    ]);
    expect(unclearTexts).toEqual(['modern', 'ASAP']);

    // Missing decisions must never appear in highlight spans
    const missingIds = new Set(missingDecisions(project).map((d) => d.id));
    for (const span of spans) {
      expect(missingIds.has(span.itemId)).toBe(false);
    }
  });

  it('classifies three Kanban columns accurately and keeps Missing guidance clean', () => {
    const project = briefSampleState('proj-kanban-test');
    expect(confirmedItems(project).map((i) => i.title)).toEqual([
      'Restaurant website',
      'Product catalogue',
      'Contact form',
    ]);
    expect(unclearItems(project).map((i) => i.title)).toEqual([
      'Design style',
      'Delivery timeline',
    ]);

    const missing = missingDecisions(project);
    expect(missing.length).toBeGreaterThanOrEqual(3);
    for (const dec of missing) {
      const guidance = suggestionGuidanceForMissing(dec);
      expect(guidance.length).toBeGreaterThan(5);
      expect(guidance).not.toMatch(/not specified|original phrase|to be confirmed/i);
    }
  });

  it('disambiguates repeated quotes using exact UTF-16 offsets', () => {
    const repeatedText = 'Build a simple website with a simple menu.';
    const firstSimple = repeatedText.indexOf('simple');
    const secondSimple = repeatedText.lastIndexOf('simple');

    const segments = buildHighlightSegments(repeatedText, [
      {
        itemId: 'item_2',
        start: secondSimple,
        end: secondSimple + 'simple'.length,
        kind: 'unclear',
        title: 'Menu simplicity',
      },
    ]);

    expect(segments.map((s) => s.text).join('')).toBe(repeatedText);
    const highlighted = segments.filter((s) => s.highlight !== null);
    expect(highlighted).toHaveLength(1);
    expect(highlighted[0]!.start).toBe(secondSimple);
    expect(highlighted[0]!.start).not.toBe(firstSimple);
  });
});

describe('BriefReady multi-project persistence & contract round-trips', () => {
  it('preserves multiple saved projects without deleting others on save', () => {
    const adapter = createMemoryStorage();
    const p1 = briefSampleState('proj-alpha');
    const p2 = briefSampleState('proj-beta');

    expect(saveProjectState(p1, adapter).ok).toBe(true);
    expect(saveProjectState(p2, adapter).ok).toBe(true);

    const listed = listAllSavedProjects(adapter);
    expect(listed.error).toBeNull();
    expect(listed.projects.map((p) => p.id).sort()).toEqual([
      'proj-alpha',
      'proj-beta',
    ]);

    // Deleting one leaves the other intact
    expect(deleteProjectState('proj-alpha', adapter).ok).toBe(true);
    const afterDelete = listAllSavedProjects(adapter);
    expect(afterDelete.projects.map((p) => p.id)).toEqual(['proj-beta']);
  });

  it('round-trips PendingChange and deactivationOrigin through storage unchanged', () => {
    const adapter = createMemoryStorage();
    const base = briefSampleState('proj-pending-roundtrip');
    const uncertainProposal = buildProposalFromReply({
      project: base,
      source: exampleReplySource('2026-12-31T11:00:00.000Z', briefSampleUncertainReplyText),
      replyDraft: briefSampleReplyDraft(base, briefSampleUncertainReplyText),
      proposalId: 'prop-uncertain-1',
    });
    expect(uncertainProposal.ok).toBe(true);
    if (!uncertainProposal.ok) return;

    const applied = applyProposal({
      project: base,
      proposal: uncertainProposal.value,
      now: '2026-12-31T11:01:00.000Z',
      revisionId: 'rev-uncertain-1',
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const pendingDec = applied.value.decisions.find((d) => d.pendingChange);
    expect(pendingDec?.pendingChange?.status).toBe('pending');

    expect(saveProjectState(applied.value, adapter).ok).toBe(true);
    const loaded = listAllSavedProjects(adapter);
    const reloadedPending = loaded.projects[0]?.decisions.find(
      (d) => d.pendingChange
    );
    expect(reloadedPending?.pendingChange).toEqual(pendingDec?.pendingChange);
  });
});

describe('BriefReady PR #6 & ClarifyLoop frontend flows', () => {
  it('supports controlled removeItem (supersede) and reopenDecision without data loss', () => {
    const project = briefSampleState('proj-commands');
    const contact = project.items.find((i) => i.title === 'Contact form')!;

    const removed = removeItem({
      project,
      itemId: contact.id,
      now: '2026-12-31T12:00:00.000Z',
      revisionId: 'rev-rm-1',
    });
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;

    expect(confirmedItems(removed.value).some((i) => i.id === contact.id)).toBe(
      false
    );
    expect(supersededItems(removed.value).some((i) => i.id === contact.id)).toBe(
      true
    );

    const dec = removed.value.decisions.find((d) => d.status === 'open')!;
    const resolved = resolveDecision({
      project: removed.value,
      decisionId: dec.id,
      answer: { optionId: null, text: 'Launch 15 Oct', evidence: [] },
      now: '2026-12-31T12:05:00.000Z',
      revisionId: 'rev-res-1',
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;

    const reopened = reopenDecision({
      project: resolved.value,
      decisionId: dec.id,
      now: '2026-12-31T12:10:00.000Z',
      revisionId: 'rev-reopen-1',
    });
    expect(reopened.ok).toBe(true);
    if (!reopened.ok) return;
    expect(
      reopened.value.decisions.find((d) => d.id === dec.id)?.status
    ).toBe('open');
  });

  it('groups ClarifyLoop proposals atomically and builds confirmed-only structured briefs', () => {
    const project = briefSampleState('proj-clarify');
    const built = buildProposalFromReply({
      project,
      source: exampleReplySource('2026-12-31T12:00:00.000Z', briefSampleReplyText),
      replyDraft: briefSampleReplyDraft(project, briefSampleReplyText),
      proposalId: 'prop-def-1',
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const rows = groupProposalChanges(project, built.value);
    expect(rows.length).toBeGreaterThan(0);

    const filtered = buildFilteredProposal(project, built.value, rows);
    const applied = applyProposal({
      project,
      proposal: filtered,
      now: '2026-12-31T12:01:00.000Z',
      revisionId: 'rev-def-1',
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const brief = buildStructuredBrief(
      applied.value,
      'Olive & Co.',
      'Restaurant website'
    );
    expect(brief).toContain('Client: Olive & Co.');
    expect(brief).toContain('Project: Restaurant website');
    expect(brief).toContain('• Restaurant website');
    expect(brief).toContain('To be confirmed');

    const readiness = computeReadiness(applied.value);
    expect(['Ready to quote', 'Review required', 'Blocked before quoting']).toContain(
      readiness.statusLabel
    );
  });

  it('keeps unreviewed live items out of confirmed deliverables checklist', () => {
    const fresh = createProjectState({
      projectId: 'proj-fresh-unreviewed',
      source: {
        id: 'src-1',
        kind: 'initial',
        text: briefSampleText,
        createdAt: '2026-12-31T10:00:00.000Z',
      },
      draft: {
        projectTitle: 'Fresh Restaurant',
        items: [
          {
            tempId: 'i1',
            title: 'Restaurant website',
            description: '',
            commitment: 'confirmed',
            specStatus: 'actionable',
            evidenceQuotes: ['restaurant website'],
            linkedDecisionTempIds: [],
          },
        ],
        decisions: [],
        dependencies: [],
        recommendations: [],
      },
      now: '2026-12-31T10:00:00.000Z',
    });
    expect(fresh.ok).toBe(true);
    if (!fresh.ok) return;

    const readiness = computeReadiness(fresh.value);
    expect(readiness.confirmedPendingReviewCount).toBe(1);
    expect(readiness.confirmedReviewedCount).toBe(0);
  });

  it('synchronizes resolved specifications, manual checklist ordering, and copy text cleanly', () => {
    const project = briefSampleState('proj-checklist-sync');
    const deadlineDec = project.decisions.find((d) =>
      /delivery date|deadline/i.test(`${d.title} ${d.question}`)
    )!;

    // Resolve deadline with verified client evidence via ClarifyLoop
    const built = buildProposalFromReply({
      project,
      source: {
        id: 'reply-date-1',
        kind: 'reply',
        text: 'We need it live by 15 January.',
        createdAt: '2026-12-31T13:00:00.000Z',
      },
      replyDraft: {
        summary: 'Client confirmed 15 January delivery date',
        newItems: [],
        itemUpdates: [],
        decisionResolutions: [
          {
            targetDecisionId: deadlineDec.id,
            selectedOptionId: null,
            customAnswerText: '15 January',
            evidenceQuotes: ['We need it live by 15 January.'],
          },
        ],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: 'prop-date-1',
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const applied = applyProposal({
      project,
      proposal: built.value,
      now: '2026-12-31T13:01:00.000Z',
      revisionId: 'rev-date-1',
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    // Resolved specification appears with clientConfirmed=true and leaves unresolved list
    const specs = resolvedSpecifications(applied.value);
    expect(specs).toHaveLength(1);
    expect(specs[0]!.value).toBe('15 January');
    expect(specs[0]!.clientConfirmed).toBe(true);

    // Resolve a second decision WITHOUT client evidence (manual note)
    const pagesDec = applied.value.decisions.find(
      (d) => d.status === 'open' && /pages/i.test(`${d.title} ${d.question}`)
    )!;
    const manualRes = resolveDecision({
      project: applied.value,
      decisionId: pagesDec.id,
      answer: { optionId: null, text: 'Home, Menu, Contact', evidence: [] },
      now: '2026-12-31T13:02:00.000Z',
      revisionId: 'rev-pages-1',
    });
    expect(manualRes.ok).toBe(true);
    if (!manualRes.ok) return;

    const allSpecs = resolvedSpecifications(manualRes.value);
    const manualSpec = allSpecs.find((s) => s.decisionId === pagesDec.id);
    expect(manualSpec?.clientConfirmed).toBe(false);

    // Brief distinguishes verified vs manual-awaiting-confirmation
    const brief = buildStructuredBrief(
      manualRes.value,
      'Olive & Co.',
      'Restaurant website'
    );
    expect(brief).toContain('Dates and deadlines: 15 January');
    expect(brief).toContain(
      'Required pages: Home, Menu, Contact (manually added — awaiting client confirmation)'
    );

    // Ordered checklist keeps confirmed vs manual internal tasks distinct & formats copy text
    const confirmed = confirmedItems(manualRes.value);
    const meta = {
      id: manualRes.value.id,
      clientId: 'client-olive',
      name: 'Restaurant website',
      color: 'cobalt' as const,
      createdAt: '2026-12-31T10:00:00.000Z',
      updatedAt: '2026-12-31T13:02:00.000Z',
      draftRequestText: briefSampleText,
      analysisOutdated: false,
      completedItemIds: [confirmed[2]!.id],
      manualChecklistItems: [
        {
          id: 'task-staging',
          text: 'Set up staging preview',
          createdAt: '2026-12-31T13:02:00.000Z',
        },
      ],
      checklistOrder: [
        confirmed[2]!.id,
        'task-staging',
        confirmed[0]!.id,
        confirmed[1]!.id,
      ],
      customQuestions: [],
      questionTextOverrides: {},
      hiddenDecisionIds: [],
      briefDraft: null,
      customBriefSections: [],
    };

    const ordered = orderedChecklistRows(manualRes.value, meta);
    expect(ordered.map((r) => r.id)).toEqual([
      confirmed[2]!.id,
      'task-staging',
      confirmed[0]!.id,
      confirmed[1]!.id,
    ]);
    expect(ordered[1]!.kind).toBe('manual');

    const copied = buildChecklistCopyText(manualRes.value, meta);
    expect(copied).toContain('PROJECT CHECKLIST');
    expect(copied).toContain('☑ Contact form');
    expect(copied).toContain('☐ Restaurant website');
    expect(copied).toContain('Internal tasks (manually added):');
    expect(copied).toContain('☐ Set up staging preview');
    expect(copied).toContain('• Delivery date: 15 January');
    expect(copied).toContain(
      '• Required pages: Home, Menu, Contact (awaiting client confirmation)'
    );
    expect(copied).toContain('Pending clarifications:');
    expect(copied).toContain('— To be confirmed');
  });

  it('classifies all five confirmed requirement types dynamically and maps Clarification Priority', () => {
    const fullText =
      'Build a modern, simple five-page restaurant website with an online booking system. Keep the budget under ₹20,000 and deliver by 20 January. I will provide all images and content.';
    const created = createProjectState({
      projectId: 'proj-5-types',
      source: {
        id: 'src-5-types',
        kind: 'initial',
        text: fullText,
        createdAt: '2026-12-31T10:00:00.000Z',
      },
      draft: {
        projectTitle: 'Five-page restaurant website',
        items: [
          {
            tempId: 'i1',
            title: 'Five-page restaurant website',
            description: '',
            commitment: 'confirmed',
            specStatus: 'actionable',
            evidenceQuotes: ['five-page restaurant website'],
            linkedDecisionTempIds: [],
          },
          {
            tempId: 'i2',
            title: 'Online booking system',
            description: '',
            commitment: 'confirmed',
            specStatus: 'actionable',
            evidenceQuotes: ['online booking system'],
            linkedDecisionTempIds: [],
          },
          {
            tempId: 'i3',
            title: 'Budget under ₹20,000',
            description: '',
            commitment: 'confirmed',
            specStatus: 'actionable',
            evidenceQuotes: ['under ₹20,000'],
            linkedDecisionTempIds: [],
          },
          {
            tempId: 'i4',
            title: '20 January',
            description: '',
            commitment: 'confirmed',
            specStatus: 'actionable',
            evidenceQuotes: ['20 January'],
            linkedDecisionTempIds: [],
          },
          {
            tempId: 'i5',
            title: 'Client provides all images and content',
            description: '',
            commitment: 'confirmed',
            specStatus: 'actionable',
            evidenceQuotes: ['I will provide all images and content.'],
            linkedDecisionTempIds: [],
          },
          {
            tempId: 'i6',
            title: 'Design style',
            description: '',
            commitment: 'tentative',
            specStatus: 'under-specified',
            evidenceQuotes: ['modern, simple'],
            linkedDecisionTempIds: [],
          },
        ],
        decisions: [
          {
            tempId: 'd_high',
            title: 'Booking confirmation flow',
            question: 'How should bookings be confirmed?',
            linkedItemTempIds: ['i2'],
            evidenceQuotes: ['online booking system'],
            origin: 'missing',
            impact: 'quote-blocking',
            options: [
              { tempId: 'o_auto', label: 'Instant email' },
              { tempId: 'o_manual', label: 'Manual approval' },
            ],
          },
          {
            tempId: 'd_med',
            title: 'Design references',
            question: 'Which design references do you prefer?',
            linkedItemTempIds: ['i6'],
            evidenceQuotes: ['modern, simple'],
            origin: 'ambiguity',
            impact: 'effort-shaping',
            options: [],
          },
          {
            tempId: 'd_low',
            title: 'Animation preference',
            question: 'Do you have a preferred animation style?',
            linkedItemTempIds: [],
            evidenceQuotes: [],
            origin: 'missing',
            impact: 'detail',
            options: [],
          },
        ],
        dependencies: [],
        recommendations: [],
      },
      now: '2026-12-31T10:00:00.000Z',
    });

    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const confirmed = confirmedItems(created.value);
    expect(confirmed.map((i) => classifyRequirementType(i))).toEqual([
      'Deliverable',
      'Feature',
      'Constraint',
      'Date',
      'Responsibility',
    ]);

    const unclear = unclearItems(created.value);
    expect(explainAmbiguity(unclear[0]!)).toContain('subjective');

    // Reviewed confirmed item stays confirmed even when an open reviewFlag exists (PR #10 rule)
    const flaggedState = {
      ...created.value,
      reviewFlags: [
        {
          id: 'f-reviewed',
          itemId: confirmed[0]!.id,
          reason: 'waiting change',
          status: 'open' as const,
        },
      ],
    };
    expect(
      itemColumnKind(flaggedState, { ...confirmed[0]!, reviewStatus: 'reviewed' })
    ).toBe('confirmed');

    // Clarification Priority mapping & manual overrides
    const decHigh = created.value.decisions.find((d) =>
      d.title.includes('Booking')
    )!;
    const decMed = created.value.decisions.find((d) =>
      d.title.includes('Design')
    )!;
    const decLow = created.value.decisions.find((d) =>
      d.title.includes('Animation')
    )!;

    expect(resolveDecisionPriority(created.value, decHigh)).toBe('high');
    expect(resolveDecisionPriority(created.value, decMed)).toBe('medium');
    expect(resolveDecisionPriority(created.value, decLow)).toBe('low');
    expect(highPriorityReason(created.value, decHigh)).toBeTruthy();

    // Manual override respected
    expect(
      resolveDecisionPriority(created.value, decLow, { [decLow.id]: 'high' })
    ).toBe('high');
  });

  it('preserves existing project state when an overwrite save fails (no delete-before-write)', () => {
    const store = new Map<string, string>();
    const normalAdapter = {
      get length() {
        return store.size;
      },
      key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };

    const original = briefSampleState('proj_overwrite_safe');
    expect(saveProjectState(original, normalAdapter).ok).toBe(true);

    const failingAdapter = {
      ...normalAdapter,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const replacement = { ...original, title: 'Replaced Title' };
    const failed = saveProjectState(replacement, failingAdapter);
    expect(failed.ok).toBe(false);

    // Original persisted project must still be intact with zero data loss.
    const list = listAllSavedProjects(normalAdapter);
    expect(list.projects).toHaveLength(1);
    expect(list.projects[0]?.title).toBe(original.title);
  });

  it('keeps decision open with warnings when a pasted manual quote contains hedging', () => {
    const base = briefSampleState('proj_hedged_manual');
    const openDec = base.decisions.find((d) => d.status === 'open')!;
    const hedgedQuote = 'Maybe we will use WhatsApp later, not sure yet.';
    const now = '2026-12-31T16:00:00.000Z';

    const built = buildProposalFromReply({
      project: base,
      source: { id: 'reply_hedged', kind: 'reply', text: hedgedQuote, createdAt: now },
      replyDraft: {
        summary: 'Client hedged on decision',
        newItems: [],
        itemUpdates: [],
        decisionResolutions: [
          {
            targetDecisionId: openDec.id,
            selectedOptionId: openDec.options[0]?.id ?? null,
            customAnswerText: openDec.options[0] ? null : 'WhatsApp',
            evidenceQuotes: [hedgedQuote],
          },
        ],
        newDecisions: [],
        newRecommendations: [],
      },
      proposalId: 'prop_hedged_manual',
    });

    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const applied = applyProposal({
      project: base,
      proposal: built.value,
      now,
      revisionId: 'rev_hedged_manual',
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const after = applied.value.decisions.find((d) => d.id === openDec.id)!;
    // Decision must remain open (not falsely reported as resolved) and emit warnings.
    expect(after.status).not.toBe('resolved');
    expect([...built.warnings, ...applied.warnings].length).toBeGreaterThan(0);
  });

  it('fixes readiness singular/plural wording, separates non-quotation review status, and formats revision labels accurately', () => {
    const base = briefSampleState('proj_wording_fixes');

    // Scenario: all quote-blocking decisions resolved, only 1 invalidated pendingChange remains
    const withOneInvalidated = {
      ...base,
      decisions: base.decisions.map((d, idx) =>
        idx === 0
          ? {
              ...d,
              status: 'resolved' as const,
              impact: 'effort-shaping' as const,
              answer: { optionId: null, text: 'Resolved', evidence: [] },
            pendingChange: {
              id: 'pc_test_1',
              targetItemId: base.items[0]!.id,
              operation: {
                kind: 'supersede' as const,
                previousLifecycle: 'active' as const,
              },
              proposalEvidence: [],
              acceptOptionId: 'opt_acc',
              status: 'invalidated' as const,
              statusReason: 'Target changed',
            },
            }
          : {
              ...d,
              status: 'resolved' as const,
              answer: { optionId: null, text: 'Resolved', evidence: [] },
            }
      ),
    };

    const readiness = computeReadiness(withOneInvalidated);
    expect(readiness.quoteBlockersCount).toBe(0);
    expect(readiness.invalidatedChangesCount).toBe(1);
    expect(readiness.statusLabel).toBe('Review required');
    expect(readiness.explanation).toContain('1 deferred scope change was invalidated and needs review.');
    expect(readiness.explanation).not.toContain('need manual review');

    // Semantic revision labels distinguish pure review checks from requirement edits
    expect(
      formatStateChangeLabel({
        type: 'update_item',
        itemId: 'i1',
        previous: { reviewStatus: 'pending' },
        next: { reviewStatus: 'reviewed' },
      })
    ).toBe('Requirement reviewed');
    expect(
      formatStateChangeLabel({
        type: 'update_item',
        itemId: 'i1',
        previous: { title: 'Old title' },
        next: { title: 'New title' },
      })
    ).toBe('Requirement updated');

    // Verified EvidenceLock link check requires exact UTF-16 match in source
    const confirmed = confirmedItems(base)[0]!;
    expect(hasVerifiedSourceLink(base, confirmed)).toBe(true);
    expect(
      hasVerifiedSourceLink(base, {
        ...confirmed,
        evidence: [
          {
            sourceId: confirmed.evidence[0]!.sourceId,
            quote: 'fabricated quote not in source',
            start: 0,
            end: 30,
          },
        ],
      })
    ).toBe(false);

    // Warning summary never shows quotation wording for storage/generic warnings
    const genericSummary = summarizeWarnings([
      'Could not save project to browser storage (QuotaExceededError).',
    ]);
    expect(genericSummary).not.toBeNull();
    expect(genericSummary!.headline).toBe('1 saved project notice.');
    expect(genericSummary!.subtext).not.toMatch(/price|quot/i);
    expect(genericSummary!.linkToQuestions).toBe(false);
    expect(genericSummary!.details).toHaveLength(1);
  });
});
