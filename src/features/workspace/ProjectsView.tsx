'use client';
import { useState } from 'react';
import type { Workspace } from './useWorkspace';

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const NONE = 'No client yet';

export function ProjectsView({ workspace: w }: { workspace: Workspace }) {
  const [filter, setFilter] = useState<string | null>(null);
  const names = [...new Set(w.projects.map((p) => w.clients[p.id] ?? NONE))].sort();
  const shown = w.projects.filter((p) => !filter || (w.clients[p.id] ?? NONE) === filter);
  return (
    <main className="enter mx-auto max-w-[56rem] space-y-6 px-6 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] leading-[34px]">Your projects</h1>
          <p className="soft">Each project is saved separately in this browser</p>
        </div>
        <button type="button" className="btn btn-ink" onClick={w.startNew}>New project</button>
      </div>
      {names.length > 1 && (
        <div role="group" aria-label="Show projects for" className="segment filters">
          <button type="button" className="tab" aria-pressed={!filter} onClick={() => setFilter(null)}>All ({w.projects.length})</button>
          {names.map((n) => <button key={n} type="button" className="tab" aria-pressed={filter === n} onClick={() => setFilter(n)}>{n}</button>)}
        </div>
      )}
      {w.projects.length === 0 ? <p className="soft">No projects yet</p> : (
        <ul className="space-y-3">
          {shown.map((p) => (
            <li key={p.id} className="panel space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="display text-base">{p.title}{w.project?.id === p.id && <span className="soft"> (open)</span>}</p>
                  <p className="soft text-[13px]">Updated {day.format(new Date(p.updatedAt))}</p>
                </div>
                <span className="flex gap-2">
                  <button type="button" className="btn btn-line btn-small" onClick={() => w.openProject(p.id)}>Open</button>
                  <button type="button" className="quiet" onClick={() => { if (window.confirm(`Delete “${p.title}” from this browser? This cannot be undone.`)) w.removeProject(p.id); }}>Delete</button>
                </span>
              </div>
              <label className="flex items-center gap-2 text-[13px]">
                <span className="soft">Client</span>
                <input defaultValue={w.clients[p.id] ?? ''} maxLength={60} placeholder="Name or company" onBlur={(e) => w.nameClient(p.id, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} className="field min-w-0 max-w-xs flex-1 px-3 py-1.5" />
              </label>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
