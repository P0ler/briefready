import type { ProjectState } from '@/lib/contracts';
import {
  deleteProject,
  exportProjectToJson,
  importProjectFromJson,
  listProjects,
  loadProject,
  saveProject,
  type CorruptedProjectEntry,
  type StorageAdapter,
  type StorageResult,
} from '@/lib/storage';
import type { WorkspaceMetaStore } from './types';

export const WORKSPACE_META_KEY = 'briefready:ui-meta:v1';

/**
 * Multi-project authoritative persistence built directly on Aditya's validated
 * `@/lib/storage`. Never deletes other saved projects as a side effect of saving.
 */
export function loadProjectStateById(
  projectId: string,
  adapter?: StorageAdapter
): StorageResult<ProjectState> {
  return loadProject(projectId, adapter);
}

export function listAllSavedProjects(adapter?: StorageAdapter): {
  projects: ProjectState[];
  corrupted: CorruptedProjectEntry[];
  warnings: string[];
  error: string | null;
} {
  const listed = listProjects(adapter);
  if (!listed.ok) {
    return {
      projects: [],
      corrupted: [],
      warnings: [],
      error: listed.error.message,
    };
  }

  const projects: ProjectState[] = [];
  const warnings = [...listed.warnings];

  for (const meta of listed.value.projects) {
    const loaded = loadProject(meta.id, adapter);
    if (loaded.ok) {
      projects.push(loaded.value);
      warnings.push(...loaded.warnings);
    } else {
      warnings.push(`Could not load saved project "${meta.title}": ${loaded.error.message}`);
    }
  }

  return {
    projects,
    corrupted: listed.value.corrupted,
    warnings,
    error: null,
  };
}

/**
 * Saves one authoritative ProjectState without modifying or deleting any other
 * stored projects in localStorage.
 */
export function saveProjectState(
  project: ProjectState,
  adapter?: StorageAdapter
): StorageResult<ProjectState> {
  const res = saveProject(project, { allowOverwrite: true }, adapter);
  if (!res.ok) return res;
  return { ok: true, value: project, warnings: res.warnings };
}

export function deleteProjectState(
  projectId: string,
  adapter?: StorageAdapter
): StorageResult<boolean> {
  return deleteProject(projectId, adapter);
}

export function parseImportedProject(raw: string): {
  ok: true;
  project: ProjectState;
  warnings: string[];
} | {
  ok: false;
  message: string;
} {
  const res = importProjectFromJson(raw);
  if (!res.ok) {
    return { ok: false, message: res.error.message };
  }
  return {
    ok: true,
    project: res.value.project,
    warnings: res.warnings,
  };
}

export function downloadProjectJson(
  project: ProjectState,
  filename?: string
): { ok: true } | { ok: false; message: string } {
  const exported = exportProjectToJson(project);
  if (!exported.ok) {
    return { ok: false, message: exported.error.message };
  }
  const safeName = (filename ?? project.title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'briefready-project';
  const url = URL.createObjectURL(
    new Blob([exported.value], { type: 'application/json' })
  );
  Object.assign(document.createElement('a'), {
    href: url,
    download: `${safeName}.json`,
  }).click();
  URL.revokeObjectURL(url);
  return { ok: true };
}

export function downloadTextFile(
  content: string,
  filename: string,
  mimeType = 'text/plain;charset=utf-8'
): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  Object.assign(document.createElement('a'), {
    href: url,
    download: filename,
  }).click();
  URL.revokeObjectURL(url);
}

/**
 * Loads frontend-only client/folder/checklist UI metadata.
 * Kept strictly separate from `briefready:project:*` authoritative storage.
 */
export function loadWorkspaceMeta(
  storage?: Pick<Storage, 'getItem'>
): WorkspaceMetaStore | null {
  try {
    const target =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!target) return null;
    const raw = target.getItem(WORKSPACE_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WorkspaceMetaStore>;
    if (
      parsed.schemaVersion !== 1 ||
      !Array.isArray(parsed.clients) ||
      !Array.isArray(parsed.projects)
    ) {
      return null;
    }
    return parsed as WorkspaceMetaStore;
  } catch {
    return null;
  }
}

export function saveWorkspaceMeta(
  meta: WorkspaceMetaStore,
  storage?: Pick<Storage, 'setItem'>
): boolean {
  try {
    const target =
      storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!target) return false;
    target.setItem(WORKSPACE_META_KEY, JSON.stringify(meta));
    return true;
  } catch {
    return false;
  }
}

/* Legacy single-project aliases retained for backward-compatible imports. */
export function load(): ProjectState | null {
  const all = listAllSavedProjects();
  return all.projects[0] ?? null;
}

export function save(project: ProjectState | null): boolean {
  if (!project) return true;
  return saveProjectState(project).ok;
}

export function parseProject(raw: string): ProjectState | null {
  const res = parseImportedProject(raw);
  return res.ok ? res.project : null;
}

export function download(project: ProjectState): void {
  downloadProjectJson(project);
}
