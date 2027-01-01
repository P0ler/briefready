import { describe, expect, it } from "vitest";
import type { ProjectState } from "@/lib/contracts";
import {
  canBeClientConfirmed,
  createProjectState,
  resolveEditedProvenance,
  validateProjectState,
} from "@/lib/engine";
import {
  RESTAURANT_EXTRACTION_DRAFT,
  RESTAURANT_INITIAL_SOURCE,
  RESTAURANT_PROJECT_STATE,
  SYNTHETIC_CREATED_AT,
} from "../fixtures";

describe("createProjectState", () => {
  it("constructs authoritative state with engine-generated canonical IDs and pending review status", () => {
    const result = createProjectState({
      projectId: "proj_canonical_1",
      source: RESTAURANT_INITIAL_SOURCE,
      draft: RESTAURANT_EXTRACTION_DRAFT,
      now: SYNTHETIC_CREATED_AT,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const state = result.value;
    expect(state.schemaVersion).toBe(1);
    expect(state.id).toBe("proj_canonical_1");
    expect(state.version).toBe(1);
    expect(state.sources).toEqual([{ ...RESTAURANT_INITIAL_SOURCE, sequence: 1 }]);
    expect(state.revisions).toHaveLength(1);
    expect(state.revisions[0]!.sourceId).toBe(RESTAURANT_INITIAL_SOURCE.id);

    // Canonical IDs are generated independently of AI tempIds
    expect(state.items.map((i) => i.id)).toEqual([
      "item_1",
      "item_2",
      "item_3",
      "item_4",
    ]);
    expect(state.decisions[0]!.id).toBe("dec_1");
    expect(state.decisions.map((d) => d.id)).toContain("dec_1");
    expect(state.decisions.map((d) => d.id)).not.toContain(
      "website.ordering_method"
    );
    expect(state.decisions[0]!.options.map((o) => o.id)).toEqual([
      "opt_1",
      "opt_2",
    ]);
    expect(state.dependencies[0]!.triggerDecisionId).toBe("dec_1");
    expect(state.dependencies[0]!.condition.optionId).toBe("opt_1");
    expect(state.dependencies[0]!.effects[0]).toEqual({
      targetType: "item",
      targetId: "item_4",
      action: "activate",
    });

    // All AI-derived items enter pending review with client-quoted provenance
    for (const item of state.items) {
      expect(item.provenance).toBe("client-quoted");
      expect(item.lifecycle).toBe("active");
      expect(item.reviewStatus).toBe("pending");
    }

    // Recommendations remain separate and pending
    expect(state.recommendations).toHaveLength(1);
    expect(state.recommendations[0]!.id).toBe("rec_1");
    expect(state.recommendations[0]!.status).toBe("pending");

    // Passes full integrity check
    expect(validateProjectState(state).ok).toBe(true);
  });
});

describe("validateProjectState", () => {
  it("accepts the valid restaurant fixture without mutating it", () => {
    const snapshot = structuredClone(RESTAURANT_PROJECT_STATE);
    const result = validateProjectState(RESTAURANT_PROJECT_STATE);

    expect(result.ok).toBe(true);
    expect(RESTAURANT_PROJECT_STATE).toEqual(snapshot);
  });

  it("rejects mismatched evidence spans", () => {
    const corrupted: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      items: [
        {
          ...RESTAURANT_PROJECT_STATE.items[0]!,
          evidence: [
            {
              sourceId: RESTAURANT_INITIAL_SOURCE.id,
              quote: "an online menu with prices and photos",
              start: 0,
              end: 37,
            },
          ],
        },
        ...RESTAURANT_PROJECT_STATE.items.slice(1),
      ],
    };

    const result = validateProjectState(corrupted);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("EVIDENCE_NOT_FOUND");
  });

  it("rejects dangling references and duplicate IDs", () => {
    const danglingRef: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      reviewFlags: [
        {
          id: "flag_bad",
          itemId: "nonexistent_item",
          reason: "Invalid link",
          status: "open",
        },
      ],
    };
    const danglingResult = validateProjectState(danglingRef);
    expect(danglingResult.ok).toBe(false);
    if (!danglingResult.ok) {
      expect(danglingResult.error.code).toBe("INVALID_REFERENCE");
    }

    const dupId: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      items: [
        RESTAURANT_PROJECT_STATE.items[0]!,
        RESTAURANT_PROJECT_STATE.items[0]!,
      ],
    };
    const dupResult = validateProjectState(dupId);
    expect(dupResult.ok).toBe(false);
    if (!dupResult.ok) {
      expect(dupResult.error.code).toBe("DUPLICATE_ID");
    }
  });

  it("rejects confirmed client-quoted items without evidence", () => {
    const ungrounded: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      items: [
        {
          ...RESTAURANT_PROJECT_STATE.items[0]!,
          evidence: [],
        },
        ...RESTAURANT_PROJECT_STATE.items.slice(1),
      ],
    };

    const result = validateProjectState(ungrounded);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("EVIDENCE_NOT_FOUND");
    }
  });

  it("rejects resolved decisions without answers and invalid dependency option references", () => {
    const noAnswer: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      decisions: [
        {
          ...RESTAURANT_PROJECT_STATE.decisions[0]!,
          status: "resolved",
          answer: null,
        },
      ],
    };
    const noAnswerResult = validateProjectState(noAnswer);
    expect(noAnswerResult.ok).toBe(false);
    if (!noAnswerResult.ok) {
      expect(noAnswerResult.error.code).toBe("INVALID_TRANSITION");
    }

    const badOption: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      dependencies: [
        {
          ...RESTAURANT_PROJECT_STATE.dependencies[0]!,
          condition: {
            operator: "equals",
            optionId: "opt_does_not_exist",
          },
        },
      ],
    };
    const badOptionResult = validateProjectState(badOption);
    expect(badOptionResult.ok).toBe(false);
    if (!badOptionResult.ok) {
      expect(badOptionResult.error.code).toBe("INVALID_REFERENCE");
    }
  });

  it("rejects builder-added content marked confirmed without client evidence, even when reviewed", () => {
    const builderConfirmed: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      items: [
        ...RESTAURANT_PROJECT_STATE.items,
        {
          id: "item_builder_ssl",
          title: "SSL certificate setup",
          description: "Added by builder for security.",
          provenance: "builder-edited",
          commitment: "confirmed",
          specStatus: "actionable",
          lifecycle: "active",
          reviewStatus: "reviewed",
          evidence: [],
          linkedDecisionIds: [],
        },
      ],
    };

    const rejected = validateProjectState(builderConfirmed);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.error.code).toBe("EVIDENCE_NOT_FOUND");
    }

    const sourceMap = new Map(
      RESTAURANT_PROJECT_STATE.sources.map((s) => [s.id, s])
    );
    expect(canBeClientConfirmed({ evidence: [] }, sourceMap)).toBe(false);

    // Legitimate builder-added tentative content without client evidence is allowed
    const builderTentative: ProjectState = {
      ...RESTAURANT_PROJECT_STATE,
      items: [
        ...RESTAURANT_PROJECT_STATE.items,
        {
          id: "item_builder_ssl",
          title: "SSL certificate setup",
          description: "Suggested by builder; not yet confirmed by client.",
          provenance: "builder-edited",
          commitment: "tentative",
          specStatus: "actionable",
          lifecycle: "active",
          reviewStatus: "pending",
          evidence: [],
          linkedDecisionIds: [],
        },
      ],
    };
    expect(validateProjectState(builderTentative).ok).toBe(true);
  });

  it("switches provenance to builder-edited when a builder edits description even if title is unchanged", () => {
    const item = RESTAURANT_PROJECT_STATE.items[0]!;
    expect(item.provenance).toBe("client-quoted");

    expect(
      resolveEditedProvenance(item, {
        description: "Expanded description rewritten by builder.",
      })
    ).toBe("builder-edited");

    expect(
      resolveEditedProvenance(item, {
        title: item.title,
        description: item.description,
      })
    ).toBe("client-quoted");
  });
});
