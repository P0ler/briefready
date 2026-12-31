import { Project } from '@/lib/schema';
import { reverify } from '@/lib/engine/verify';

const KEY = 'briefready.project.v1';

/** Returns null when nothing usable is saved. Imported or stored data is always re-verified. */
export function parseProject(raw: string): Project | null {
  try {
    const parsed = Project.safeParse(JSON.parse(raw));
    return parsed.success ? reverify(parsed.data) : null;
  } catch {
    return null;
  }
}

export function load(): Project | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parseProject(raw) : null;
  } catch {
    return null;
  }
}

/** false when the browser blocks storage, so the screen can say the work will not be kept. */
export function save(project: Project | null): boolean {
  try {
    if (project) localStorage.setItem(KEY, JSON.stringify(project));
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

export function download(project: Project) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'briefready-project.json' });
  a.click();
  URL.revokeObjectURL(url);
}
