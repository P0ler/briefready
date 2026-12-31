'use client';
import type { ProjectState } from '@/lib/contracts';
import { BriefView } from './BriefView';

const ignore = () => {};

/** The real brief screen showing the made-up example. Look only: nothing in it can be used. */
export function BriefPreview({ demo, onOpen }: { demo: ProjectState; onOpen: () => void }) {
  return (
    <section className="border-t border-[var(--line)] bg-[var(--low)] px-6 py-24" aria-labelledby="preview-title">
      <div className="mx-auto max-w-[77rem]">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <h2 id="preview-title" className="huge">This is the brief you get</h2>
            <p className="soft mt-4 text-lg">The real screen, filled with the made-up example</p>
          </div>
          <button type="button" className="btn btn-ink btn-xl" onClick={onOpen}>Open this brief</button>
        </div>
        <div className="preview-window mt-12">
          <div inert>
            <BriefView embedded project={demo} update={ignore} onAsk={ignore} wording={null} onWording={ignore} />
          </div>
        </div>
      </div>
    </section>
  );
}
