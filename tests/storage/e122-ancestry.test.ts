import { describe, expect, it } from "vitest";
import type { ProjectState, Source } from "@/lib/contracts";
import { loadProject, saveProject, type StorageAdapter } from "@/lib/storage";

const T1 = "2027-01-01T09:00:00.000Z";
const T2 = "2027-01-01T09:10:00.000Z";
const T3 = "2027-01-01T09:20:00.000Z";

function makeMemoryStorage(): StorageAdapter {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key(index: number) {
      return [...data.keys()][index] ?? null;
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
}

function makeBase(): ProjectState {
  const s1: Source = { id: "s1", kind: "initial", text: "Website brief.", createdAt: T1, sequence: 1 };
  return {
    schemaVersion: 1,
    id: "proj_anc",
    title: "Base v5",
    version: 5,
    createdAt: T1,
    updatedAt: T1,
    sources: [s1],
    items: [],
    decisions: [],
    dependencies: [],
    recommendations: [],
    reviewFlags: [],
    revisions: [{ id: "rev_1", sourceId: "s1", createdAt: T1, summary: "Init", changes: [] }],
  };
}

describe("E12.2 — Revision Ancestry Verification (P10)", () => {
  it("rejects higher-version divergent revision history without overwriting saved data", () => {
    const store = makeMemoryStorage();
    const base = makeBase();
    expect(saveProject(base, {}, store).ok).toBe(true);

    const branchA: ProjectState = {
      ...base,
      version: 6,
      title: "Tab A title",
      revisions: [...base.revisions, { id: "rev_6A", sourceId: null, createdAt: T2, summary: "Tab A", changes: [] }],
    };
    const branchB: ProjectState = {
      ...base,
      version: 7,
      title: "Tab B title",
      revisions: [
        ...base.revisions,
        { id: "rev_6B", sourceId: null, createdAt: T2, summary: "Tab B 1", changes: [] },
        { id: "rev_7B", sourceId: null, createdAt: T3, summary: "Tab B 2", changes: [] },
      ],
    };

    expect(saveProject(branchA, {}, store).ok).toBe(true);
    const conflict = saveProject(branchB, {}, store);
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) {
      expect(conflict.error.code).toBe("VERSION_CONFLICT");
    }

    const loaded = loadProject(base.id, store);
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.value.title).toBe("Tab A title");
      expect(loaded.value.version).toBe(6);
    }

    // Explicit allowOverwrite: true succeeds.
    expect(saveProject(branchB, { allowOverwrite: true }, store).ok).toBe(true);
  });

  it("allows legitimate multi-step saves and idempotent same-version saves", () => {
    const store = makeMemoryStorage();
    const base = makeBase();
    expect(saveProject(base, {}, store).ok).toBe(true);

    const v7: ProjectState = {
      ...base,
      version: 7,
      title: "Multi-step v7",
      revisions: [
        ...base.revisions,
        { id: "rev_6", sourceId: null, createdAt: T2, summary: "Step 6", changes: [] },
        { id: "rev_7", sourceId: null, createdAt: T3, summary: "Step 7", changes: [] },
      ],
    };
    expect(saveProject(v7, {}, store).ok).toBe(true);
    // Identical same-version save is an idempotent no-op.
    expect(saveProject(v7, {}, store).ok).toBe(true);
  });

  it("rejects matching revision IDs when historical revision contents were modified", () => {
    const store = makeMemoryStorage();
    const base = makeBase();
    expect(saveProject(base, {}, store).ok).toBe(true);

    const forgedHigher: ProjectState = {
      ...base,
      version: 6,
      title: "Tampered history v6",
      revisions: [
        { ...base.revisions[0]!, summary: "Altered historical summary" },
        { id: "rev_6", sourceId: null, createdAt: T2, summary: "Step 6", changes: [] },
      ],
    };
    const res = saveProject(forgedHigher, {}, store);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("VERSION_CONFLICT");
    }
    const loaded = loadProject(base.id, store);
    expect(loaded.ok && loaded.value.revisions[0]!.summary).toBe("Init");
  });
});
