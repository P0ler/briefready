import { describe, expect, it } from "vitest";
import {
  STORAGE_KEY_PREFIX,
  deleteProject,
  listProjects,
  loadProject,
  saveProject,
  type StorageAdapter,
} from "@/lib/storage";
import { RESTAURANT_PROJECT_STATE } from "../fixtures";

function createAdapter(overrides: Partial<StorageAdapter> = {}): StorageAdapter {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
    key: (i) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
    ...overrides,
  };
}

describe("E5.5B Priority 4 — persistence failure and guard branches", () => {
  it("handles expectedVersion mismatches and missing-project optimistic saves", () => {
    const adapter = createAdapter();

    const missingExpect = saveProject(
      RESTAURANT_PROJECT_STATE,
      { expectedVersion: 1 },
      adapter
    );
    expect(missingExpect.ok).toBe(false);
    if (!missingExpect.ok) expect(missingExpect.error.code).toBe("STALE_VERSION");

    expect(saveProject(RESTAURANT_PROJECT_STATE, {}, adapter).ok).toBe(true);

    const wrongExpect = saveProject(
      { ...RESTAURANT_PROJECT_STATE, version: 2 },
      { expectedVersion: 99 },
      adapter
    );
    expect(wrongExpect.ok).toBe(false);
    if (!wrongExpect.ok) expect(wrongExpect.error.code).toBe("STALE_VERSION");
  });

  it("refuses to overwrite a corrupted entry unless allowOverwrite is true", () => {
    const adapter = createAdapter();
    adapter.setItem(`${STORAGE_KEY_PREFIX}${RESTAURANT_PROJECT_STATE.id}`, "{bad");

    const blocked = saveProject(RESTAURANT_PROJECT_STATE, {}, adapter);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error.code).toBe("INVALID_PROJECT");

    const forced = saveProject(
      RESTAURANT_PROJECT_STATE,
      { allowOverwrite: true },
      adapter
    );
    expect(forced.ok).toBe(true);
    expect(loadProject(RESTAURANT_PROJECT_STATE.id, adapter).ok).toBe(true);
  });

  it("handles invalid projectId, missing delete, and storage exceptions cleanly", () => {
    const adapter = createAdapter();
    expect(loadProject("   ", adapter).ok).toBe(false);
    expect(deleteProject("   ", adapter).ok).toBe(false);

    const notFound = deleteProject("proj_absent", adapter);
    expect(notFound.ok).toBe(false);
    if (!notFound.ok) expect(notFound.error.code).toBe("NOT_FOUND");

    const throwingAdapter = createAdapter({
      get length() {
        return 1;
      },
      key: () => {
        throw new Error("boom");
      },
      getItem: () => {
        const err = new Error("denied");
        err.name = "SecurityError";
        throw err;
      },
      removeItem: () => {
        const err = new Error("denied");
        err.name = "SecurityError";
        throw err;
      },
    });
    expect(listProjects(throwingAdapter).ok).toBe(false);
    expect(saveProject(RESTAURANT_PROJECT_STATE, {}, throwingAdapter).ok).toBe(false);
    expect(deleteProject(RESTAURANT_PROJECT_STATE.id, throwingAdapter).ok).toBe(false);
  });
});
