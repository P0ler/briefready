import type { ProjectState } from '@/lib/contracts';
import { deleteProject, exportProjectToJson, importProjectFromJson, listProjects, loadProject, saveProject, type SavedProjectMetadata } from '@/lib/storage';

/** Which project is on screen. An empty string means the user started a new one. */
const CURRENT = 'briefready.current';

function current(value?: string): string | null {
  try {
    if (value !== undefined) window.localStorage.setItem(CURRENT, value);
    return window.localStorage.getItem(CURRENT);
  } catch {
    return null;
  }
}

/** Client names, by project id. Kept apart from the project, whose shape is the team's shared contract. */
const CLIENTS = 'briefready.clients';

export function clients(): Record<string, string> {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(CLIENTS) ?? '{}');
    if (!saved || typeof saved !== 'object') return {};
    return Object.fromEntries(Object.entries(saved).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch {
    return {};
  }
}

export function setClient(id: string, name: string): void {
  const all = clients();
  if (name.trim()) all[id] = name.slice(0, 60);
  else delete all[id];
  try {
    window.localStorage.setItem(CLIENTS, JSON.stringify(all));
  } catch {
    // A blocked store only loses the label; the project itself reports its own save failure.
  }
}

/** Every saved project, newest first. */
export function list(): SavedProjectMetadata[] {
  const result = listProjects();
  return result.ok ? result.value.projects : [];
}

export function open(id: string): ProjectState | null {
  const found = loadProject(id);
  if (!found.ok) return null;
  current(id);
  return found.value;
}

/** The project that was open last time. */
export function load(): ProjectState | null {
  const id = current();
  if (id === '') return null;
  const latest = id ?? list()[0]?.id;
  return latest ? open(latest) : null;
}

/** Each project has its own entry. false when it could not be saved. */
export function save(project: ProjectState): boolean {
  current(project.id);
  return saveProject(project, { allowOverwrite: true }).ok;
}

/** The saved copy, without making it the open project. */
export function peek(id: string): ProjectState | null {
  const found = loadProject(id);
  return found.ok ? found.value : null;
}

/** For a file, which may be older than the saved copy. The old copy goes back if the new one can't be saved. */
export function replace(project: ProjectState): boolean {
  const old = peek(project.id);
  deleteProject(project.id);
  const saved = save(project);
  if (!saved && old) save(old);
  return saved;
}

export function startNew(): void {
  current('');
}

export function remove(id: string): void {
  deleteProject(id);
  setClient(id, '');
  if (current() === id) current('');
}

export function parseProject(raw: string): ProjectState | null {
  const result = importProjectFromJson(raw);
  return result.ok ? result.value.project : null;
}

export function download(project: ProjectState): void {
  const json = exportProjectToJson(project);
  if (!json.ok) return;
  const url = URL.createObjectURL(new Blob([json.value], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: 'briefready-project.json' }).click();
  URL.revokeObjectURL(url);
}
