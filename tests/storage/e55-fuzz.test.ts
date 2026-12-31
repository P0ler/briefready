import { describe, expect, it } from "vitest";
import { MAX_IMPORT_BYTES, importProjectFromJson } from "@/lib/storage";
import { RESTAURANT_PROJECT_STATE } from "../fixtures";

function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("E5.5 structured fuzzing (storage & import validation)", () => {
  it("gracefully rejects 300 seeded malformed and adversarial JSON payloads without throwing", () => {
    const rng = makeRng(20261256);
    const mutations = [
      () => JSON.stringify({ ...RESTAURANT_PROJECT_STATE, schemaVersion: 2 }),
      () => JSON.stringify({ ...RESTAURANT_PROJECT_STATE, schemaVersion: "1" }),
      () => JSON.stringify({ ...RESTAURANT_PROJECT_STATE, id: "" }),
      () => JSON.stringify({ ...RESTAURANT_PROJECT_STATE, version: -1 }),
      () =>
        JSON.stringify({
          ...RESTAURANT_PROJECT_STATE,
          items: [RESTAURANT_PROJECT_STATE.items[0], RESTAURANT_PROJECT_STATE.items[0]],
        }),
      () =>
        JSON.stringify({
          ...RESTAURANT_PROJECT_STATE,
          items: [
            {
              ...RESTAURANT_PROJECT_STATE.items[0],
              evidence: [{ sourceId: "src_initial_1", quote: "fake", start: 0, end: 4 }],
            },
          ],
        }),
      () =>
        JSON.stringify({
          ...RESTAURANT_PROJECT_STATE,
          reviewFlags: [
            { id: "f1", itemId: "dangling_id", reason: "bad", status: "open" },
          ],
        }),
      () =>
        JSON.stringify({
          ...RESTAURANT_PROJECT_STATE,
          decisions: [
            {
              ...RESTAURANT_PROJECT_STATE.decisions[0],
              pendingChange: {
                id: "pc_bad",
                targetItemId: "item_missing",
                acceptOptionId: "opt_online_pay",
                operation: { kind: "supersede", previousLifecycle: "active" },
                proposalEvidence: [
                  { sourceId: "src_initial_1", quote: "fake", start: 0, end: 4 },
                ],
                status: "bogus",
              },
            },
          ],
        }),
      () => '{"__proto__":{"polluted":true},"schemaVersion":1}',
      () => '{"constructor":{"prototype":{"polluted":true}}}',
      () => "{".repeat(1 + Math.floor(rng() * 50)),
      () => JSON.stringify(null),
      () => JSON.stringify(Math.floor(rng() * 1000)),
      () => JSON.stringify([1, 2, 3]),
    ];

    let scenarios = 0;
    for (let i = 0; i < 300; i++) {
      const payload = mutations[Math.floor(rng() * mutations.length)]!();
      const result = importProjectFromJson(payload);
      expect(result.ok, `fuzz scenario=${i}`).toBe(false);
      scenarios++;
    }

    // Explicit oversized payload check
    const huge = importProjectFromJson("x".repeat(MAX_IMPORT_BYTES + 1));
    expect(huge.ok).toBe(false);
    if (!huge.ok) expect(huge.error.code).toBe("IMPORT_TOO_LARGE");

    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(scenarios).toBe(300);
  });
});
