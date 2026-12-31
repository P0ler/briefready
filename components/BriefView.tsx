'use client';
import type { Project } from '@/lib/schema';
import { compileBrief, toText } from '@/lib/engine/compile';
import { CopyButton } from './ui';

export function BriefView({ project }: { project: Project }) {
  const out = compileBrief(project);
  const lists = [
    { title: 'Deliverables checklist', lines: out.deliverables },
    { title: 'Questions for the client', lines: out.questions },
    { title: 'Not included', lines: out.exclusions },
  ];
  return (
    <article className="paper px-6 py-7 sm:px-9">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-3xl font-bold">Project brief</h2>
        <CopyButton text={toText(project)} label="Copy brief" className="btn btn-ink" />
      </div>
      {out.brief.map((part) => (
        <section key={part.heading} className="mb-5">
          <h3 className="mb-1.5 text-lg font-bold">{part.heading}</h3>
          {part.lines.length ? <ul className="list-disc space-y-1 pl-5">{part.lines.map((l, i) => <li key={i}>{l}</li>)}</ul> : <p className="soft">Nothing yet.</p>}
        </section>
      ))}
      {lists.map((l) => (
        <section key={l.title} className="mt-6 border-t border-[oklch(0.86_0.02_268)] pt-5">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="text-lg font-bold">{l.title}</h3>
            {l.lines.length > 0 && <CopyButton text={l.lines.map((x) => `- ${x}`).join('\n')} label="Copy" />}
          </div>
          {l.lines.length ? <ul className="list-disc space-y-1 pl-5">{l.lines.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="soft">Nothing yet.</p>}
        </section>
      ))}
      <p className="soft mt-6 text-sm">This is a working draft. It is not proof that your client agrees.</p>
    </article>
  );
}
