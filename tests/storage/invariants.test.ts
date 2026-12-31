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
import { RESTAURANT_PROJECT_STATE } from "../fixtures";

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

describe("E5.4C seeded invariant testing (storage)", () => {
  it("preserves exact equality across 150 generated multi-revision export/import and save/load round-trips", () => {
    let scenarios = 0;

    for (let i = 0; i < 150; i++) {
      const adapter = createMemoryAdapter();
      const base: ProjectState = {
        ...RESTAURANT_PROJECT_STATE,
        id: `proj_inv_${i}`,
        title: `Generated Project #${i} 🍕`,
      };

      const v2 = updateItemManually({
        project: base,
        itemId: "item_menu",
        patch: { reviewStatus: "reviewed" },
        now: "2026-12-31T07:00:00.000Z",
        revisionId: `rev_inv_${i}_2`,
      });
      expect(v2.ok).toBe(true);
      if (!v2.ok) continue;

      const v3 = resolveDecision({
        project: v2.value,
        decisionId: "dec_ordering_method",
        answer: {
          optionId: i % 2 === 0 ? "opt_whatsapp" : "opt_online_pay",
          text: i % 2 === 0 ? "WhatsApp" : "Online payment",
          evidence: [],
        },
        now: "2026-12-31T08:00:00.000Z",
        revisionId: `rev_inv_${i}_3`,
      });
      expect(v3.ok).toBe(true);
      if (!v3.ok) continue;

      const saved = saveProject(v3.value, {}, adapter);
      expect(saved.ok).toBe(true);
      const loaded = loadProject(v3.value.id, adapter);
      expect(loaded.ok).toBe(true);
      if (loaded.ok) {
        expect(loaded.value).toEqual(v3.value);
      }

      const exported = exportProjectToJson(v3.value);
      expect(exported.ok).toBe(true);
      if (!exported.ok) continue;
      const imported = importProjectFromJson(exported.value);
      expect(imported.ok).toBe(true);
      if (imported.ok) {
        expect(imported.value.project).toEqual(v3.value);
      }

      // Failed subsequent write preserves existing v3 data
      const quotaErr = new Error("quota");
      quotaErr.name = "QuotaExceededError";
      adapter.failSetWith = quotaErr;
      const failedSave = saveProject(
        { ...v3.value, version: v3.value.version + 1, title: "Should fail" },
        {},
        adapter
      );
      expect(failedSave.ok).toBe(false);
      adapter.failSetWith = undefined;
      const stillV3 = loadProject(v3.value.id, adapter);
      expect(stillV3.ok).toBe(true);
      if (stillV3.ok) expect(stillV3.value).toEqual(v3.value);

      scenarios++;
    }

    expect(scenarios).toBe(150);
  });
});
