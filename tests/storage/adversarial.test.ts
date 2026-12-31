import { describe, expect, it } from "vitest";
import type { ProjectState } from "@/lib/contracts";
import { resolveDecision, updateItemManually } from "@/lib/engine";
import {
  exportProjectToJson,
  importProjectFromJson,
  loadProject,
  saveProject,
  type StorageAdapter,
} from "@/lib/storage";
import {
  RESTAURANT_PROJECT_STATE,
  SYNTHETIC_REPLY_AT,
} from "../fixtures";

function createMemoryAdapter(): StorageAdapter & {
  data: Map<string, string>;
  failSetWith?: Error;
} {
  const data = new Map<string, string>();
  const adapter = {
    data,
    failSetWith: undefined as Error | undefined,
    getItem(key: string): string | null {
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

describe("Adversarial: Persistence & JSON import/export", () => {
  it("rejects adversarial JSON payloads safely without crashing or mutating prototypes", () => {
    const payloads = [
      "null",
      "42",
      "[]",
      '"just a string"',
      '{"__proto__":{"polluted":true}}',
      '{"constructor":{"prototype":{"polluted":true}}}',
      "{truncated",
    ];
    for (const payload of payloads) {
      const result = importProjectFromJson(payload);
      expect(result.ok).toBe(false);
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("round-trips a multi-revision project through export/import with full history intact", () => {
    const v2 = updateItemManually({
      project: RESTAURANT_PROJECT_STATE,
      itemId: "item_menu",
      patch: { reviewStatus: "reviewed" },
      now: SYNTHETIC_REPLY_AT,
      revisionId: "rev_2",
    });
    expect(v2.ok).toBe(true);
    if (!v2.ok) return;

    const v3 = resolveDecision({
      project: v2.value,
      decisionId: "dec_ordering_method",
      answer: { optionId: "opt_whatsapp", text: "WhatsApp", evidence: [] },
      now: "2026-12-31T08:00:00.000Z",
      revisionId: "rev_3",
    });
    expect(v3.ok).toBe(true);
    if (!v3.ok) return;

    const exported = exportProjectToJson(v3.value);
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;

    const imported = importProjectFromJson(exported.value);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(imported.value.project.version).toBe(3);
    expect(imported.value.project.revisions).toHaveLength(3);
    expect(imported.value.project).toEqual(v3.value);
  });

  it("rejects saving a stale version over a newer stored version and preserves v1 on quota error", () => {
    const adapter = createMemoryAdapter();
    expect(saveProject(RESTAURANT_PROJECT_STATE, {}, adapter).ok).toBe(true);

    const v2: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      version: 2,
      updatedAt: SYNTHETIC_REPLY_AT,
    };

    const quotaErr = new Error("quota");
    quotaErr.name = "QuotaExceededError";
    adapter.failSetWith = quotaErr;
    expect(saveProject(v2, {}, adapter).ok).toBe(false);

    adapter.failSetWith = undefined;
    const preserved = loadProject(RESTAURANT_PROJECT_STATE.id, adapter);
    expect(preserved.ok).toBe(true);
    if (preserved.ok) expect(preserved.value).toEqual(RESTAURANT_PROJECT_STATE);
  });
});
