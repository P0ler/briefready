import type { Project } from '../schema';
import { enforce, findAll } from './shared';

export { findQuote } from './shared';

/** Re-applies the evidence rules to a project from outside, such as an imported JSON file. */
export function reverify(project: Project): Project {
  return {
    ...project,
    items: project.items.map((item) => enforce(item, project.sources)),
    history: project.history.filter((change) => {
      const source = project.sources.find((s) => s.id === change.evidence.sourceId);
      return source !== undefined && findAll(source.text, change.evidence.quote).length > 0;
    }),
  };
}
