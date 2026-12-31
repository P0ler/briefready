'use client';
import { useState } from 'react';
import type { ProjectState } from '@/lib/contracts';
import { compileArtifacts, updateItemManually } from '@/lib/engine';
import { CATEGORY_LABEL, CopyButton, SourceSheet, type Category } from '@/components/ui';
import { activeItems, addedSuggestions, categoryOf, hasOpenFlag, highlightsFor, missingDecisions, suggestions } from './selectors';
import { PointList } from './PointList';
import type { Change, Workspace } from './useWorkspace';

type Props = { embedded?: boolean; project: ProjectState; update: Workspace['update']; onAsk: () => void; wording: Workspace['wording']; onWording: Workspace['setWording'] };

export function BriefView({ embedded = false, project, update, onAsk, wording, onWording }: Props) {
  const [tab, setTab] = useState<'Points' | 'Brief'>('Points');
  const [active, setActive] = useState<string | null>(null);
  const [focus, setFocus] = useState<Category | null>(null);
  const items = activeItems(project);
  const counts: Record<Category, number> = {
    confirmed: 0, unclear: 0, excluded: 0, missing: missingDecisions(project).length, suggested: suggestions(project).length,
  };
  for (const item of items) counts[categoryOf(project, item)]++;
  counts.suggested += addedSuggestions(project).length;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const acceptable = items.filter((i) => i.reviewStatus === 'pending' && !hasOpenFlag(project, i.id));
  const open = project.decisions.filter((d) => d.status === 'open').length;

  /** Clicking a highlighted phrase goes to its point, which may be far down the list. */
  function showPoint(id: string) {
    setTab('Points'); setFocus(null); setActive(id);
    requestAnimationFrame(() => document.getElementById(`point-${id}`)?.scrollIntoView({ block: 'nearest' }));
  }

  // inside the landing page preview this is not the page's main content
  const Root = embedded ? 'div' : 'main';

  return (
    <Root className="enter mx-auto max-w-[80rem] space-y-6 px-6 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] leading-[34px]">Quote-checked project brief</h1>
          <p className="soft">Only points you have checked, with the client’s own words behind them, count as agreed</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div role="tablist" aria-label="Brief view" className="segment">
            {(['Points', 'Brief'] as const).map((t) => <button key={t} role="tab" type="button" aria-selected={tab === t} className="tab" onClick={() => setTab(t)}>{t}</button>)}
          </div>
          {acceptable.length > 0 && <button type="button" className="btn btn-line" onClick={() => update(...acceptable.map((i): Change => (at) => updateItemManually({ ...at, itemId: i.id, patch: { reviewStatus: 'reviewed' } })))}>Accept {acceptable.length} quoted</button>}
          <button type="button" className="btn btn-ink" onClick={onAsk}>Draft questions ({open})</button>
        </div>
      </div>
      {tab === 'Points' && (
        <div role="group" aria-label="Brief point filter" className="segment filters">
          <button type="button" aria-pressed={focus === null} onClick={() => setFocus(null)} className="tab">All ({total})</button>
          {(Object.keys(CATEGORY_LABEL) as Category[]).filter((c) => counts[c] || focus === c).map((c) => (
            <button key={c} type="button" aria-pressed={focus === c} onClick={() => setFocus(c)} className="tab">{CATEGORY_LABEL[c]} ({counts[c]})</button>
          ))}
        </div>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[5fr_7fr]">
        <div className="min-w-0 space-y-4 lg:sticky lg:top-6">
          {project.sources.map((s) => (
            <SourceSheet key={s.id} title={s.kind === 'initial' ? 'Source client message' : 'Client reply'} text={s.text}
              highlights={highlightsFor(project, s)} active={active} focus={focus} onPick={setActive} onOpen={showPoint} showRule={s.kind === 'initial'} />
          ))}
        </div>
        <div className="min-w-0">
          {tab === 'Points'
            ? <PointList project={project} focus={focus} active={active} onPick={setActive} update={update} />
            : <Artifacts project={project} wording={wording} onWording={onWording} />}
        </div>
      </div>
    </Root>
  );
}

function Artifacts({ project, wording, onWording }: Pick<Props, 'project' | 'wording' | 'onWording'>) {
  const result = compileArtifacts(project);
  if (!result.ok) return <p role="alert" className="panel p-6">{result.error.message}</p>;
  // the copied brief goes to people, so internal labels are taken out
  const out = {
    ...result.value,
    brief: result.value.brief
      .split('\n')
      .filter((line) => !line.endsWith('(dismissed)'))
      .join('\n')
      .replace(/^- \[(?:quote-blocking|effort-shaping|detail)\] /gm, '- ')
      .replace(/ \((?:pending|accepted)\)$/gm, ''),
  };
  // Wording edits here change only the copy, not the project. A project change rebuilds it.
  const brief = wording?.base === out.brief ? wording.text : out.brief;
  const lists = [
    { title: 'Deliverables checklist', lines: out.checklist.map((x) => x.text) },
    { title: 'Questions for the client', lines: out.questions.map((x) => x.text) },
    { title: 'Not included', lines: out.exclusions.map((x) => x.text) },
  ];
  return (
    <article className="enter panel p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[22px]">Project brief</h2>
        <CopyButton text={brief} label="Copy brief" className="btn btn-ink btn-small" />
      </div>
      <label htmlFor="brief" className="soft text-[13px]">You can edit the wording before copying</label>
      <textarea id="brief" rows={14} value={brief} onChange={(e) => onWording({ base: out.brief, text: e.target.value })} className="field mt-1 w-full p-3 text-base" />
      {lists.map((l) => (
        <section key={l.title} className="mt-6 border-t border-[var(--rule)] pt-5">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="font-medium">{l.title}</h3>
            {l.lines.length > 0 && <CopyButton text={l.lines.map((x) => `- ${x}`).join('\n')} label="Copy" />}
          </div>
          {l.lines.length ? <ul className="list-disc space-y-1 pl-5">{l.lines.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="soft">Nothing yet</p>}
        </section>
      ))}
      <p className="soft mt-6 text-sm">This is a working draft. It is not proof that your client agrees.</p>
    </article>
  );
}
