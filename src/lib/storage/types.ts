import type { ProjectState } from "@/lib/contracts";

/** Dedicated namespace prefix for BriefReady projects in localStorage. */
export const STORAGE_KEY_PREFIX = "briefready.project.v1.";

/** Maximum accepted UTF-8 byte size for imported/stored project JSON (5 MB). */
export const MAX_IMPORT_BYTES = 5_000_000;

export type StorageErrorCode =
  | "STORAGE_UNAVAILABLE"
  | "ACCESS_DENIED"
  | "QUOTA_EXCEEDED"
  | "MALFORMED_JSON"
  | "UNSUPPORTED_SCHEMA_VERSION"
  | "INVALID_PROJECT"
  | "NOT_FOUND"
  | "STALE_VERSION"
  | "VERSION_CONFLICT"
  | "IMPORT_TOO_LARGE";

export interface StorageError {
  code: StorageErrorCode;
  message: string;
}

export type StorageResult<T> =
  | {
      ok: true;
      value: T;
      warnings: string[];
    }
  | {
      ok: false;
      error: StorageError;
    };

/**
 * Minimal localStorage-compatible adapter interface for dependency injection
 * and automated testing without browser globals.
 */
export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
}

export interface SavedProjectMetadata {
  id: string;
  title: string;
  version: number;
  schemaVersion: 1;
  createdAt: string;
  updatedAt: string;
}

export interface CorruptedProjectEntry {
  key: string;
  projectId: string;
  error: StorageError;
}

export interface ProjectListResult {
  projects: SavedProjectMetadata[];
  corrupted: CorruptedProjectEntry[];
}

export interface SaveProjectOptions {
  /** Optional optimistic concurrency guard matching the currently saved version. */
  expectedVersion?: number;
  /** Explicitly allow replacing divergent same-version or corrupted entries. */
  allowOverwrite?: boolean;
}

export interface ImportProjectResult {
  project: ProjectState;
  conflictWithExistingId: boolean;
  existingMetadata: SavedProjectMetadata | null;
}
