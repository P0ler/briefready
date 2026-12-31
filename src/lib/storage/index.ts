import type { ProjectState } from '@/lib/contracts';
import { validateProjectState } from '@/lib/engine';

const KEY = 'briefready.state.v1';

/** null when nothing usable. Imported and stored data is always re-verified. */
export function parseProject(raw: string): ProjectState | null {
  try {
    const result = validateProjectState(JSON.parse(raw));
    return result.ok ? result.value : null;
  } catch {
    return null;
  }
}

export function load(): ProjectState | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parseProject(raw) : null;
  } catch {
    return null;
  }
}

/** false when the browser blocks storage. */
export function save(project: ProjectState | null): boolean {
  try {
    if (project) localStorage.setItem(KEY, JSON.stringify(project));
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

export function download(project: ProjectState) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: 'briefready-project.json' }).click();
  URL.revokeObjectURL(url);
}
