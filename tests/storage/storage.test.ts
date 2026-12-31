import { describe, expect, it } from "vitest";
import type { ProjectState } from "@/lib/contracts";
import {
  MAX_IMPORT_BYTES,
  STORAGE_KEY_PREFIX,
  deleteProject,
  exportProjectToJson,
  importProjectFromJson,
  listProjects,
  loadProject,
  saveProject,
  type StorageAdapter,
} from "@/lib/storage";
import { RESTAURANT_PROJECT_STATE } from "../fixtures";

function createMemoryAdapter(): StorageAdapter & {
  data: Map<string, string>;
  failSetWith?: Error;
  failGetWith?: Error;
} {
  const data = new Map<string, string>();
  const adapter = {
    data,
    failSetWith: undefined as Error | undefined,
    failGetWith: undefined as Error | undefined,
    getItem(key: string): string | null {
      if (adapter.failGetWith) throw adapter.failGetWith;
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      if (adapter.failSetWith) throw adapter.failSetWith;
      data.set(key, value);
    },
    removeItem(key: string): void {
      data.delete(key);
    },
    key(index: number): string | null {
      return [...data.keys()][index] ?? null;
    },
    get length(): number {
      return data.size;
    },
  };
  return adapter;
}

describe("Project storage and JSON import/export", () => {
  it("saves, loads, lists, and deletes multiple independent projects without mutating input", () => {
    const adapter = createMemoryAdapter();
    const snapshot = structuredClone(RESTAURANT_PROJECT_STATE);
    const secondProject: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      id: "proj_second",
      title: "Second Project",
      updatedAt: "2026-12-31T08:00:00.000Z",
    };

    const save1 = saveProject(RESTAURANT_PROJECT_STATE, {}, adapter);
    const save2 = saveProject(secondProject, {}, adapter);
    expect(save1.ok).toBe(true);
    expect(save2.ok).toBe(true);
    expect(RESTAURANT_PROJECT_STATE).toEqual(snapshot);

    const loaded = loadProject(RESTAURANT_PROJECT_STATE.id, adapter);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.value).toEqual(RESTAURANT_PROJECT_STATE);
    }

    const listed = listProjects(adapter);
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect(listed.value.corrupted).toHaveLength(0);
      expect(listed.value.projects.map((p) => p.id)).toEqual([
        "proj_second",
        RESTAURANT_PROJECT_STATE.id,
      ]);
    }

    const deleted = deleteProject("proj_second", adapter);
    expect(deleted.ok).toBe(true);
    expect(loadProject("proj_second", adapter).ok).toBe(false);
    expect(loadProject(RESTAURANT_PROJECT_STATE.id, adapter).ok).toBe(true);
  });

  it("round-trips export and import preserving source text, UTF-16 evidence, and revision history", () => {
    const adapter = createMemoryAdapter();
    const exported = exportProjectToJson(RESTAURANT_PROJECT_STATE);
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;

    const imported = importProjectFromJson(exported.value, adapter);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(imported.value.conflictWithExistingId).toBe(false);
    expect(imported.value.existingMetadata).toBeNull();
    expect(imported.value.project).toEqual(RESTAURANT_PROJECT_STATE);
    // Import must not automatically save into storage
    expect(adapter.length).toBe(0);
  });

  it("flags duplicate project import without overwriting existing saved project", () => {
    const adapter = createMemoryAdapter();
    saveProject(RESTAURANT_PROJECT_STATE, {}, adapter);

    const updatedCopy: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      title: "Renamed Imported Copy",
      version: 2,
    };
    const exported = exportProjectToJson(updatedCopy);
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;

    const imported = importProjectFromJson(exported.value, adapter);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(imported.value.conflictWithExistingId).toBe(true);
    expect(imported.value.existingMetadata?.id).toBe(RESTAURANT_PROJECT_STATE.id);
    expect(imported.value.existingMetadata?.version).toBe(1);

    // Existing project remains intact
    const stored = loadProject(RESTAURANT_PROJECT_STATE.id, adapter);
    expect(stored.ok).toBe(true);
    if (stored.ok) expect(stored.value.title).toBe(RESTAURANT_PROJECT_STATE.title);
  });

  it("rejects malformed JSON, unsupported schema versions, oversized imports, bad evidence, and invalid references", () => {
    const malformed = importProjectFromJson("{not valid json");
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.error.code).toBe("MALFORMED_JSON");

    const unsupported = importProjectFromJson(
      JSON.stringify({ ...RESTAURANT_PROJECT_STATE, schemaVersion: 2 })
    );
    expect(unsupported.ok).toBe(false);
    if (!unsupported.ok) {
      expect(unsupported.error.code).toBe("UNSUPPORTED_SCHEMA_VERSION");
    }

    const oversized = importProjectFromJson("a".repeat(MAX_IMPORT_BYTES + 1));
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.error.code).toBe("IMPORT_TOO_LARGE");

    const badEvidence: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      items: [
        {
          ...RESTAURANT_PROJECT_STATE.items[0]!,
          evidence: [
            {
              sourceId: "src_initial_1",
              quote: "an online menu with prices and photos",
              start: 0,
              end: 37,
            },
          ],
        },
        ...RESTAURANT_PROJECT_STATE.items.slice(1),
      ],
    };
    const badEvResult = importProjectFromJson(JSON.stringify(badEvidence));
    expect(badEvResult.ok).toBe(false);
    if (!badEvResult.ok) expect(badEvResult.error.code).toBe("INVALID_PROJECT");

    const badRef: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      reviewFlags: [
        {
          id: "flag_dangling",
          itemId: "item_missing",
          reason: "Dangling link",
          status: "open",
        },
      ],
    };
    const badRefResult = importProjectFromJson(JSON.stringify(badRef));
    expect(badRefResult.ok).toBe(false);
    if (!badRefResult.ok) expect(badRefResult.error.code).toBe("INVALID_PROJECT");
  });

  it("rejects stale writes and divergent same-version saves while allowing idempotent identical saves", () => {
    const adapter = createMemoryAdapter();
    const v2: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      version: 2,
      updatedAt: "2026-12-31T08:00:00.000Z",
    };

    expect(saveProject(v2, {}, adapter).ok).toBe(true);
    // Identical same-version save succeeds idempotently
    expect(saveProject(v2, {}, adapter).ok).toBe(true);

    // Older version is rejected as stale
    const stale = saveProject(RESTAURANT_PROJECT_STATE, {}, adapter);
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error.code).toBe("STALE_VERSION");

    // Divergent same-version save is rejected as conflict
    const divergent: ProjectState = { ...v2, title: "Divergent Title" };
    const conflict = saveProject(divergent, {}, adapter);
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.error.code).toBe("VERSION_CONFLICT");

    // Explicit overwrite succeeds
    expect(saveProject(divergent, { allowOverwrite: true }, adapter).ok).toBe(true);
  });

  it("handles quota exceeded and access denied errors while preserving existing valid data", () => {
    const adapter = createMemoryAdapter();
    expect(saveProject(RESTAURANT_PROJECT_STATE, {}, adapter).ok).toBe(true);

    const quotaErr = new Error("quota");
    quotaErr.name = "QuotaExceededError";
    adapter.failSetWith = quotaErr;

    const v2: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      version: 2,
      title: "Unsaved v2",
    };
    const failed = saveProject(v2, {}, adapter);
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error.code).toBe("QUOTA_EXCEEDED");

    // Previous valid data preserved
    adapter.failSetWith = undefined;
    const loaded = loadProject(RESTAURANT_PROJECT_STATE.id, adapter);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(loaded.value.version).toBe(1);

    const secErr = new Error("denied");
    secErr.name = "SecurityError";
    adapter.failGetWith = secErr;
    const denied = loadProject(RESTAURANT_PROJECT_STATE.id, adapter);
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe("ACCESS_DENIED");
  });

  it("keeps valid projects accessible when another stored entry is corrupted", () => {
    const adapter = createMemoryAdapter();
    expect(saveProject(RESTAURANT_PROJECT_STATE, {}, adapter).ok).toBe(true);
    adapter.data.set(`${STORAGE_KEY_PREFIX}proj_corrupt`, "{corrupted json");

    const listed = listProjects(adapter);
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.value.projects.map((p) => p.id)).toEqual([
      RESTAURANT_PROJECT_STATE.id,
    ]);
    expect(listed.value.corrupted).toHaveLength(1);
    expect(listed.value.corrupted[0]!.projectId).toBe("proj_corrupt");
    // Corrupted entry is not silently deleted
    expect(adapter.data.has(`${STORAGE_KEY_PREFIX}proj_corrupt`)).toBe(true);
  });
});
