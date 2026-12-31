'use client';
import { useState } from 'react';
import type { Item, ProjectState } from '@/lib/contracts';
import { updateItemManually, updateRecommendationStatus } from '@/lib/engine';
import { Tag, type Category } from '@/components/ui';
import { activeItems, addedSuggestions, categoryOf, hasOpenFlag, missingDecisions, suggestions, waitingChange } from './selectors';
import type { Workspace } from './useWorkspace';

const ORDER: Category[] = ['confirmed', 'unclear', 'excluded'];

/** A button that removes itself would drop keyboard focus, so hand it to the card first. */
const focusCard = (button: HTMLElement) => button.closest<HTMLElement>('[tabindex="-1"]')?.focus();

type Props = { project: ProjectState; focus: Category | null; active: string | null; onPick: (id: string | null) => void; update: Workspace['update'] };

export function PointList({ project, focus, active, onPick, update }: Props) {
  const items = activeItems(project)
    .map((item) => ({ item, category: categoryOf(project, item) }))
    .filter((x) => !focus || x.category === focus)
    .sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category));
  const missing = !focus || focus === 'missing' ? missingDecisions(project) : [];
  const ideas = !focus || focus === 'suggested' ? [...suggestions(project), ...addedSuggestions(project)] : [];
  const setAside = project.reviewFlags.filter((f) => f.itemId === null && f.status === 'open');
  return (
    <div className="space-y-3">
      <ul className="space-y-3">
        {items.map(({ item, category }, i) => (
          <Point key={item.id} project={project} item={item} category={category} delay={Math.min(i, 6) * 45} active={active === item.id} onPick={onPick} update={update} />
        ))}
        {missing.map((d) => (
          <li key={d.id} className="panel p-4">
            <Tag category="missing" />
            <p className="display mt-2 text-base">{d.title}</p>
            <p className="soft text-[13px]">Not in the client’s message</p>
          </li>
        ))}
        {ideas.map((r) => (
          <li key={r.id} tabIndex={-1} className="panel p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Tag category="suggested" />
              <span className="ml-auto flex gap-1">
                {r.status === 'pending' && <button type="button" className="btn btn-line btn-small" onClick={(e) => { focusCard(e.currentTarget); update((at) => updateRecommendationStatus({ ...at, recommendationId: r.id, status: 'accepted' })); }}>Add to brief</button>}
                <button type="button" className="quiet" onClick={() => update((at) => updateRecommendationStatus({ ...at, recommendationId: r.id, status: 'dismissed' }))}>{r.status === 'pending' ? 'Dismiss' : 'Remove'}</button>
              </span>
            </div>
            <p className="display mt-2 text-base">{r.title}</p>
            <p className="soft text-[13px]">{r.status === 'pending' ? 'An AI suggestion. The client did not ask for it.' : 'Added to the brief as your addition. The client did not ask for it.'}</p>
          </li>
        ))}
      </ul>
      {!items.length && !missing.length && !ideas.length && <p className="soft">Nothing here</p>}
      {!focus && setAside.length > 0 && (
        <div className="recess p-4">
          <h2 className="text-base">Set aside</h2>
          <ul className="soft mt-2 space-y-1 text-[13px]">{setAside.map((f) => <li key={f.id}>{f.reason}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

function Point({ project, item, category, delay, active, onPick, update }: {
  project: ProjectState; item: Item; category: Category; delay: number; active: boolean;
  onPick: (id: string | null) => void; update: Workspace['update'];
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.title);
  // saying no to something is not doubt about it
  const flagged = category !== 'excluded' && item.reviewStatus === 'pending' && hasOpenFlag(project, item.id);
  const waiting = waitingChange(project, item.id)?.pendingChange;
  const proposed = waiting?.operation.kind === 'revise' ? waiting.operation.next.title : waiting && 'removing this';
  const fromReply = project.sources.some((s) => s.kind === 'reply' && s.id === item.evidence.at(-1)?.sourceId);
  const quote = item.evidence.at(-1)?.quote;
  const notes = [
    item.reviewStatus === 'pending' && 'Needs your check',
    flagged && 'Check the wording',
    waiting && `Waiting for the client: ${proposed ?? 'a change'}`,
    item.specStatus === 'under-specified' && 'Has an open question',
    item.provenance === 'builder-edited' && 'Your wording, not the client’s',
  ].filter(Boolean);
  return (
    <li className="arrive" style={{ '--d': `${delay}ms` } as React.CSSProperties}>
      <div id={`point-${item.id}`} tabIndex={-1} onMouseEnter={() => onPick(item.id)} onMouseLeave={() => onPick(null)} onFocus={() => onPick(item.id)}
        className={`panel p-4 ${fromReply ? 'changed' : ''} ${active ? '!border-[var(--ink)]' : ''}`}>
        <div className="flex flex-wrap items-center gap-2">
          <Tag category={category} />
          <span className="ml-auto flex flex-wrap gap-1">
            {item.reviewStatus === 'pending' && <button type="button" className="btn btn-line btn-small" onClick={(e) => { focusCard(e.currentTarget); update((at) => updateItemManually({ ...at, itemId: item.id, patch: { reviewStatus: 'reviewed' } })); }}>{category === 'unclear' ? 'Keep as unclear' : 'Accept'}</button>}
            {category === 'unclear' && item.evidence.length > 0 && <button type="button" className="btn btn-line btn-small" onClick={(e) => { focusCard(e.currentTarget); update((at) => updateItemManually({ ...at, itemId: item.id, patch: { commitment: 'confirmed', reviewStatus: 'reviewed' } })); }}>Mark confirmed</button>}
            <button type="button" className="quiet" onClick={() => { setDraft(item.title); setEditing(!editing); }}>{editing ? 'Cancel' : 'Edit'}</button>
          </span>
        </div>
        {editing ? (
          <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); update((at) => updateItemManually({ ...at, itemId: item.id, patch: { title: draft.trim() } })); setEditing(false); }}>
            <label className="sr-only" htmlFor={`edit-${item.id}`}>Edit this point</label>
            <input id={`edit-${item.id}`} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { focusCard(e.currentTarget); setEditing(false); } }} className="field min-w-0 flex-1 px-3 py-1.5" />
            <button className="btn btn-ink btn-small" disabled={!draft.trim()}>Save</button>
          </form>
        ) : (
          <p className="display mt-2 text-base">{item.title}</p>
        )}
        {quote && <p className="recess num soft mt-2 !rounded-md px-3 py-2">Quote: “{quote}”</p>}
        {notes.length > 0 && <p className="mt-2 text-[13px] font-semibold text-[var(--accent)]">{notes.join('. ')}</p>}
      </div>
    </li>
  );
}
