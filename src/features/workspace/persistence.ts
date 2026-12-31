import type { ProjectState } from '@/lib/contracts';
import { deleteProject, exportProjectToJson, importProjectFromJson, listProjects, loadProject, saveProject } from '@/lib/storage';

/** The screens work on one project at a time: the most recently saved one. */
export function load(): ProjectState | null {
  const list = listProjects();
  const latest = list.ok ? list.value.projects[0] : undefined;
  const found = latest && loadProject(latest.id);
  return found?.ok ? found.value : null;
}

/** false when the project could not be saved. null clears what is saved. */
export function save(project: ProjectState | null): boolean {
  const list = listProjects();
  if (!list.ok) return false;
  for (const old of list.value.projects) if (old.id !== project?.id) deleteProject(old.id);
  if (!project) return true;
  // The saved example always has the same id, so reopening it starts again at version 1.
  if (project.version === 1) deleteProject(project.id);
  return saveProject(project, { allowOverwrite: true }).ok;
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
