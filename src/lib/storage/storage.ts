import { ProjectStateSchema, type ProjectState } from "@/lib/contracts";
import { getSourceSequenceMap, validateProjectState } from "@/lib/engine";
import {
  MAX_IMPORT_BYTES,
  STORAGE_KEY_PREFIX,
  type CorruptedProjectEntry,
  type ImportProjectResult,
  type ProjectListResult,
  type SavedProjectMetadata,
  type SaveProjectOptions,
  type StorageAdapter,
  type StorageError,
  type StorageErrorCode,
  type StorageResult,
} from "./types";

function ok<T>(value: T, warnings: string[] = []): StorageResult<T> {
  return { ok: true, value, warnings };
}

function fail<T = never>(
  code: StorageErrorCode,
  message: string
): StorageResult<T> {
  return { ok: false, error: { code, message } };
}

function projectKey(projectId: string): string {
  return `${STORAGE_KEY_PREFIX}${projectId}`;
}

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, current: unknown) => {
    if (current && typeof current === "object" && !Array.isArray(current)) {
      return Object.fromEntries(
        Object.entries(current as Record<string, unknown>).sort(([a], [b]) =>
          a < b ? -1 : a > b ? 1 : 0
        )
      );
    }
    return current;
  });
}

function toMetadata(project: ProjectState): SavedProjectMetadata {
  return {
    id: project.id,
    title: project.title,
    version: project.version,
    schemaVersion: project.schemaVersion,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

function classifyStorageException(error: unknown): StorageError {
  if (typeof error === "object" && error !== null) {
    const err = error as { name?: unknown; code?: unknown };
    if (
      err.name === "QuotaExceededError" ||
      err.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
      err.code === 22 ||
      err.code === 1014
    ) {
      return {
        code: "QUOTA_EXCEEDED",
        message: "Browser storage is full. Your previous save was kept. Export a backup before deleting any old projects to free space.",
      };
    }
    if (err.name === "SecurityError") {
      return {
        code: "ACCESS_DENIED",
        message: "This browser blocked local saving. Export a backup to keep your latest changes.",
      };
    }
  }
  return {
    code: "ACCESS_DENIED",
    message: "Unable to access browser storage.",
  };
}

/**
 * Lazily retrieves `window.localStorage` without accessing browser globals at
 * module initialization time.
 */
export function getDefaultStorageAdapter(): StorageAdapter | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

function resolveAdapter(
  adapter?: StorageAdapter
): StorageResult<StorageAdapter> {
  const resolved = adapter ?? getDefaultStorageAdapter();
  if (!resolved) {
    return fail(
      "STORAGE_UNAVAILABLE",
      "Browser localStorage is not available in this environment."
    );
  }
  return ok(resolved);
}

function validateProjectObject(
  project: ProjectState
): StorageResult<ProjectState> {
  const parsed = ProjectStateSchema.safeParse(project);
  if (!parsed.success) {
    return fail("INVALID_PROJECT", "Project state failed schema validation.");
  }

  const verified = validateProjectState(parsed.data);
  if (!verified.ok) {
    return fail("INVALID_PROJECT", verified.error.message);
  }

  return ok(verified.value, verified.warnings);
}

/**
 * Deterministic, idempotent, non-destructive migration for legacy
 * `schemaVersion: 1` projects whose sources lack `sequence`.
 * Does not modify already-sequenced projects or mutate input objects.
 */
export function migrateLegacySourceSequences(project: ProjectState): ProjectState {
  if (project.sources.every((s) => s.sequence !== undefined)) {
    return project;
  }
  const seqMap = getSourceSequenceMap(project.sources);
  return {
    ...project,
    sources: project.sources.map((src) => ({
      ...src,
      sequence: src.sequence ?? seqMap.get(src.id)!,
    })),
  };
}

function parseAndValidateJson(rawJson: string): StorageResult<ProjectState> {
  if (typeof rawJson !== "string") {
    return fail("MALFORMED_JSON", "Project data must be a JSON string.");
  }

  if (utf8ByteLength(rawJson) > MAX_IMPORT_BYTES) {
    return fail(
      "IMPORT_TOO_LARGE",
      `Project JSON exceeds the maximum supported size of ${MAX_IMPORT_BYTES} bytes.`
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return fail("MALFORMED_JSON", "Project data is not valid JSON.");
  }

  if (
    typeof parsed === "object" &&
    parsed !== null &&
    "schemaVersion" in parsed &&
    (parsed as { schemaVersion?: unknown }).schemaVersion !== 1
  ) {
    return fail(
      "UNSUPPORTED_SCHEMA_VERSION",
      `Unsupported project schema version; only schemaVersion 1 is supported.`
    );
  }

  const schemaResult = ProjectStateSchema.safeParse(parsed);
  if (!schemaResult.success) {
    return fail("INVALID_PROJECT", "Project JSON failed schema validation.");
  }

  const verified = validateProjectState(schemaResult.data);
  if (!verified.ok) {
    return fail("INVALID_PROJECT", verified.error.message);
  }

  return ok(verified.value, verified.warnings);
}

/**
 * Validates and saves a `ProjectState` to storage.
 *
 * - Rejects stale writes where `project.version < existing.version` or where
 *   `options.expectedVersion` does not match the saved version.
 * - Identical same-version saves are idempotent no-ops.
 * - Divergent same-version saves fail with `VERSION_CONFLICT` unless
 *   `options.allowOverwrite` is explicitly set.
 * - Failed writes preserve the previous stored record.
 */
export function saveProject(
  project: ProjectState,
  options: SaveProjectOptions = {},
  adapter?: StorageAdapter
): StorageResult<SavedProjectMetadata> {
  const validated = validateProjectObject(project);
  if (!validated.ok) return validated;

  const storeResult = resolveAdapter(adapter);
  if (!storeResult.ok) return storeResult;
  const store = storeResult.value;
  const key = projectKey(validated.value.id);

  let existingRaw: string | null;
  try {
    existingRaw = store.getItem(key);
  } catch (error) {
    const classified = classifyStorageException(error);
    return fail(classified.code, classified.message);
  }

  if (existingRaw !== null) {
    const existingParsed = parseAndValidateJson(existingRaw);
    if (!existingParsed.ok) {
      if (!options.allowOverwrite) {
        return fail(
          "INVALID_PROJECT",
          `Existing stored project "${validated.value.id}" is corrupted. Confirm explicit overwrite before replacing it.`
        );
      }
    } else {
      const existing = existingParsed.value;
      if (
        options.expectedVersion !== undefined &&
        existing.version !== options.expectedVersion
      ) {
        return fail(
          "STALE_VERSION",
          `Expected saved version ${options.expectedVersion} but found version ${existing.version}.`
        );
      }
      if (validated.value.version < existing.version) {
        return fail(
          "STALE_VERSION",
          `Cannot overwrite newer saved version ${existing.version} with older version ${validated.value.version}.`
        );
      }
      if (validated.value.version === existing.version) {
        if (canonicalJson(validated.value) === canonicalJson(existing)) {
          return ok(toMetadata(existing), validated.warnings);
        }
        if (!options.allowOverwrite) {
          return fail(
            "VERSION_CONFLICT",
            `Divergent data detected for project "${validated.value.id}" at version ${existing.version}.`
          );
        }
      }
      if (validated.value.version > existing.version && !options.allowOverwrite) {
        const isAncestor =
          validated.value.revisions.length >= existing.revisions.length &&
          existing.revisions.every(
            (rev, idx) =>
              canonicalJson(validated.value.revisions[idx]) === canonicalJson(rev)
          );
        if (!isAncestor) {
          return fail(
            "VERSION_CONFLICT",
            `Incoming project "${validated.value.id}" (version ${validated.value.version}) has a revision history that diverges from saved version ${existing.version}.`
          );
        }
      }
    }
  } else if (options.expectedVersion !== undefined) {
    return fail(
      "STALE_VERSION",
      `Expected saved version ${options.expectedVersion} for project "${validated.value.id}" but no saved project exists.`
    );
  }

  try {
    store.setItem(key, JSON.stringify(validated.value));
  } catch (error) {
    const classified = classifyStorageException(error);
    return fail(classified.code, classified.message);
  }

  return ok(toMetadata(validated.value), validated.warnings);
}

/**
 * Loads and validates a saved project by ID. Does not delete or repair
 * corrupted records.
 */
export function loadProject(
  projectId: string,
  adapter?: StorageAdapter
): StorageResult<ProjectState> {
  if (typeof projectId !== "string" || projectId.trim().length === 0) {
    return fail("INVALID_PROJECT", "projectId must be a non-empty string.");
  }

  const storeResult = resolveAdapter(adapter);
  if (!storeResult.ok) return storeResult;

  let raw: string | null;
  try {
    raw = storeResult.value.getItem(projectKey(projectId));
  } catch (error) {
    const classified = classifyStorageException(error);
    return fail(classified.code, classified.message);
  }

  if (raw === null) {
    return fail("NOT_FOUND", `Project "${projectId}" was not found in storage.`);
  }

  return parseAndValidateJson(raw);
}

/**
 * Lists metadata for all valid saved BriefReady projects and separately
 * reports any corrupted entries without deleting them or blocking valid ones.
 */
export function listProjects(
  adapter?: StorageAdapter
): StorageResult<ProjectListResult> {
  const storeResult = resolveAdapter(adapter);
  if (!storeResult.ok) return storeResult;
  const store = storeResult.value;

  const projects: SavedProjectMetadata[] = [];
  const corrupted: CorruptedProjectEntry[] = [];

  try {
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (!key || !key.startsWith(STORAGE_KEY_PREFIX)) continue;
      const projectId = key.slice(STORAGE_KEY_PREFIX.length);
      const raw = store.getItem(key);
      if (raw === null) continue;

      const parsed = parseAndValidateJson(raw);
      if (parsed.ok) {
        projects.push(toMetadata(parsed.value));
      } else {
        corrupted.push({ key, projectId, error: parsed.error });
      }
    }
  } catch (error) {
    const classified = classifyStorageException(error);
    return fail(classified.code, classified.message);
  }

  projects.sort((a, b) => {
    const timeDiff = b.updatedAt.localeCompare(a.updatedAt);
    return timeDiff !== 0 ? timeDiff : a.id.localeCompare(b.id);
  });

  return ok({ projects, corrupted });
}

/**
 * Deletes a saved project by ID.
 */
export function deleteProject(
  projectId: string,
  adapter?: StorageAdapter
): StorageResult<true> {
  if (typeof projectId !== "string" || projectId.trim().length === 0) {
    return fail("INVALID_PROJECT", "projectId must be a non-empty string.");
  }

  const storeResult = resolveAdapter(adapter);
  if (!storeResult.ok) return storeResult;
  const store = storeResult.value;
  const key = projectKey(projectId);

  try {
    if (store.getItem(key) === null) {
      return fail("NOT_FOUND", `Project "${projectId}" was not found in storage.`);
    }
    store.removeItem(key);
  } catch (error) {
    const classified = classifyStorageException(error);
    return fail(classified.code, classified.message);
  }

  return ok(true);
}

/**
 * Exports a validated `ProjectState` as readable, portable JSON containing
 * only authoritative project data.
 */
export function exportProjectToJson(
  project: ProjectState
): StorageResult<string> {
  const validated = validateProjectObject(project);
  if (!validated.ok) return validated;
  return ok(JSON.stringify(validated.value, null, 2), validated.warnings);
}

/**
 * Parses and validates an untrusted JSON string as a `ProjectState` without
 * saving or overwriting any existing stored project. Reports whether a project
 * with the same ID already exists in storage.
 */
export function importProjectFromJson(
  rawJson: string,
  adapter?: StorageAdapter
): StorageResult<ImportProjectResult> {
  const validated = parseAndValidateJson(rawJson);
  if (!validated.ok) return validated;

  let conflictWithExistingId = false;
  let existingMetadata: SavedProjectMetadata | null = null;

  const store = adapter ?? getDefaultStorageAdapter();
  if (store) {
    try {
      const existingRaw = store.getItem(projectKey(validated.value.id));
      if (existingRaw !== null) {
        conflictWithExistingId = true;
        const existingParsed = parseAndValidateJson(existingRaw);
        if (existingParsed.ok) {
          existingMetadata = toMetadata(existingParsed.value);
        }
      }
    } catch {
      // Storage read failure during conflict check should not block pure validation.
    }
  }

  return ok(
    {
      project: validated.value,
      conflictWithExistingId,
      existingMetadata,
    },
    validated.warnings
  );
}
