import { describe, expect, it } from "vitest";
import {
  AnalyseRequestSchema,
  AnalyseResponseSchema,
  ApiErrorResponseSchema,
  ChangeProposalSchema,
  DependencyEffectSchema,
  EvidenceSchema,
  ExtractionDraftSchema,
  ProjectArtifactsSchema,
  ProjectStateSchema,
  ReplyRequestSchema,
  ReplyResponseSchema,
  StateChangeSchema,
} from "@/lib/contracts";
import {
  API_ERROR_RESPONSE_SAMPLE,
  RESTAURANT_ANALYSE_SUCCESS_RESPONSE,
  RESTAURANT_CHANGE_PROPOSAL,
  RESTAURANT_EXTRACTION_DRAFT,
  RESTAURANT_INITIAL_SOURCE,
  RESTAURANT_PROJECT_STATE,
  RESTAURANT_REPLY_SOURCE,
  RESTAURANT_REPLY_SUCCESS_RESPONSE,
} from "./fixtures";

describe("Shared contracts", () => {
  it("parses valid synthetic fixtures and verifies fixture quote offsets", () => {
    expect(
      ExtractionDraftSchema.safeParse(RESTAURANT_EXTRACTION_DRAFT).success
    ).toBe(true);
    expect(
      ProjectStateSchema.safeParse(RESTAURANT_PROJECT_STATE).success
    ).toBe(true);
    expect(
      ChangeProposalSchema.safeParse(RESTAURANT_CHANGE_PROPOSAL).success
    ).toBe(true);
    expect(
      AnalyseResponseSchema.safeParse(RESTAURANT_ANALYSE_SUCCESS_RESPONSE)
        .success
    ).toBe(true);
    expect(
      ReplyResponseSchema.safeParse(RESTAURANT_REPLY_SUCCESS_RESPONSE).success
    ).toBe(true);
    expect(
      ApiErrorResponseSchema.safeParse(API_ERROR_RESPONSE_SAMPLE).success
    ).toBe(true);

    // Verify all fixture evidence spans match their source text exactly
    const sourceMap = new Map([
      [RESTAURANT_INITIAL_SOURCE.id, RESTAURANT_INITIAL_SOURCE.text],
      [RESTAURANT_REPLY_SOURCE.id, RESTAURANT_REPLY_SOURCE.text],
    ]);

    for (const item of RESTAURANT_PROJECT_STATE.items) {
      for (const ev of item.evidence) {
        expect(sourceMap.get(ev.sourceId)?.slice(ev.start, ev.end)).toBe(
          ev.quote
        );
      }
    }

    for (const decision of RESTAURANT_PROJECT_STATE.decisions) {
      for (const ev of decision.evidence) {
        expect(sourceMap.get(ev.sourceId)?.slice(ev.start, ev.end)).toBe(
          ev.quote
        );
      }
    }
  });

  it("rejects invalid enum values", () => {
    const invalidProject = {
      ...RESTAURANT_PROJECT_STATE,
      items: [
        {
          ...RESTAURANT_PROJECT_STATE.items[0],
          commitment: "guaranteed",
        },
      ],
    };
    expect(ProjectStateSchema.safeParse(invalidProject).success).toBe(false);

    const invalidError = {
      success: false,
      error: {
        code: "UNKNOWN_CODE",
        message: "Something failed",
        retryable: false,
      },
    };
    expect(ApiErrorResponseSchema.safeParse(invalidError).success).toBe(false);
  });

  it("rejects invalid evidence offset structures", () => {
    expect(
      EvidenceSchema.safeParse({
        sourceId: "src_1",
        quote: "hello",
        start: -1,
        end: 4,
      }).success
    ).toBe(false);

    expect(
      EvidenceSchema.safeParse({
        sourceId: "src_1",
        quote: "hello",
        start: 0,
        end: 0,
      }).success
    ).toBe(false);

    expect(
      EvidenceSchema.safeParse({
        sourceId: "src_1",
        quote: "hello",
        start: 10,
        end: 5,
      }).success
    ).toBe(false);

    expect(
      EvidenceSchema.safeParse({
        sourceId: "src_1",
        quote: "hello",
        start: 1.5,
        end: 5,
      }).success
    ).toBe(false);
  });

  it("rejects invalid dependency target/action combinations", () => {
    expect(
      DependencyEffectSchema.safeParse({
        targetType: "item",
        targetId: "item_1",
        action: "reopen",
      }).success
    ).toBe(false);

    expect(
      DependencyEffectSchema.safeParse({
        targetType: "decision",
        targetId: "dec_1",
        action: "reopen",
      }).success
    ).toBe(true);
  });

  it("rejects malformed API requests and responses", () => {
    expect(AnalyseRequestSchema.safeParse({ text: "" }).success).toBe(false);
    expect(AnalyseRequestSchema.safeParse({}).success).toBe(false);
    expect(
      ReplyRequestSchema.safeParse({
        project: RESTAURANT_PROJECT_STATE,
        reply: "",
      }).success
    ).toBe(false);

    expect(
      AnalyseResponseSchema.safeParse({
        success: true,
        data: { proposal: RESTAURANT_CHANGE_PROPOSAL, warnings: [] },
      }).success
    ).toBe(false);

    expect(
      ReplyResponseSchema.safeParse({
        success: true,
        data: { project: RESTAURANT_PROJECT_STATE, warnings: [] },
      }).success
    ).toBe(false);
  });

  it("rejects invalid change operations", () => {
    expect(
      StateChangeSchema.safeParse({
        type: "json_patch",
        path: "/items/0/title",
        value: "hacked",
      }).success
    ).toBe(false);

    expect(
      StateChangeSchema.safeParse({
        type: "supersede_item",
        itemId: "item_1",
        supersededByItemId: null,
        previousLifecycle: "active",
        nextLifecycle: "active",
      }).success
    ).toBe(false);
  });

  it("rejects unsupported schema versions", () => {
    const v2Project = {
      ...RESTAURANT_PROJECT_STATE,
      schemaVersion: 2,
    };
    expect(ProjectStateSchema.safeParse(v2Project).success).toBe(false);
  });

  it("validates ProjectArtifacts shape", () => {
    const validArtifacts = {
      brief: "Spice Garden Restaurant Website\n- Online menu (To be confirmed)",
      checklist: [{ itemId: "item_menu", text: "Online menu with prices and photos" }],
      questions: [
        {
          decisionId: "dec_ordering_method",
          text: "Will customers pay online or via WhatsApp?",
          impact: "quote-blocking",
        },
      ],
      exclusions: [
        {
          itemId: "item_loyalty_exclusion",
          text: "Loyalty points and mobile app",
        },
      ],
    };
    expect(ProjectArtifactsSchema.safeParse(validArtifacts).success).toBe(true);
  });
});
