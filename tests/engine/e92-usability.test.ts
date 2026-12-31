import { describe, expect, it } from "vitest";
import type { Source } from "@/lib/contracts";
import {
  applyProposal,
  buildProposalFromReply,
  createProjectState,
  removeItem,
  updateItemManually,
  validateProjectState,
} from "@/lib/engine";

const NOW = "2026-12-31T16:30:00.000Z";
const src = (id: string, kind: Source["kind"], text: string): Source => ({
  id,
  kind,
  text,
  createdAt: NOW,
});

function unwrap<T>(
  r: { ok: true; value: T; warnings: string[] } | { ok: false; error: { message: string } }
) {
  if (!r.ok) throw new Error(r.error.message);
  return { value: r.value, warnings: r.warnings };
}

describe("E9.2 — final engine usability polish", () => {
  it("uses requirement title (not internal item ID) in builder-edited warning and stops warning after supersede", () => {
    const created = unwrap(
      createProjectState({
        projectId: "proj_e92_warn",
        source: src("s1", "initial", "Need a contact form on the website."),
        draft: {
          projectTitle: "Website",
          items: [
            {
              tempId: "i1",
              title: "Contact form",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["Need a contact form on the website."],
              linkedDecisionTempIds: [],
            },
          ],
          decisions: [],
          dependencies: [],
          recommendations: [],
        },
        now: NOW,
      })
    ).value;

    const edited = unwrap(
      updateItemManually({
        project: created,
        itemId: created.items[0]!.id,
        patch: { title: "Contact & enquiry form" },
        now: NOW,
        revisionId: "rev_edit",
      })
    );

    expect(edited.warnings.some((w) => w.includes("Contact & enquiry form"))).toBe(true);
    expect(edited.warnings.some((w) => /\bitem_1\b/.test(w))).toBe(false);

    const removed = unwrap(
      removeItem({
        project: edited.value,
        itemId: created.items[0]!.id,
        now: NOW,
        revisionId: "rev_remove",
      })
    ).value;

    // Historical item preserved, but no stale builder-edited warning on active validation.
    expect(removed.items[0]!.lifecycle).toBe("superseded");
    const rechecked = unwrap(validateProjectState(removed));
    expect(rechecked.warnings.some((w) => w.includes("Contact & enquiry form"))).toBe(false);
  });

  it("suppresses negation warning on excluded items while keeping uncertainty/conditional and confirmed negation", () => {
    const created = unwrap(
      createProjectState({
        projectId: "proj_e92_neg",
        source: src(
          "s1",
          "initial",
          "We do not need online payments. Maybe skip SMS alerts for now. We do not want complex logins."
        ),
        draft: {
          projectTitle: "Site",
          items: [
            {
              tempId: "i1",
              title: "Online payments",
              description: "",
              commitment: "excluded",
              specStatus: "actionable",
              evidenceQuotes: ["We do not need online payments."],
              linkedDecisionTempIds: [],
            },
            {
              tempId: "i2",
              title: "SMS alerts",
              description: "",
              commitment: "excluded",
              specStatus: "actionable",
              evidenceQuotes: ["Maybe skip SMS alerts for now."],
              linkedDecisionTempIds: [],
            },
            {
              tempId: "i3",
              title: "Simple logins",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["We do not want complex logins."],
              linkedDecisionTempIds: [],
            },
          ],
          decisions: [],
          dependencies: [],
          recommendations: [],
        },
        now: NOW,
      })
    );

    // Excluded item with plain negation: NO negation warning.
    expect(
      created.warnings.some((w) => /Negation wording/i.test(w) && w.includes("Online payments"))
    ).toBe(false);
    // Excluded item with uncertainty: STILL warned.
    expect(
      created.warnings.some((w) => /Uncertainty wording/i.test(w) && w.includes("SMS alerts"))
    ).toBe(true);
    // Confirmed item with negation: STILL warned.
    expect(
      created.warnings.some((w) => /Negation wording/i.test(w) && w.includes("Simple logins"))
    ).toBe(true);
  });

  it("deduplicates identical warnings in validateProjectState", () => {
    const created = unwrap(
      createProjectState({
        projectId: "proj_e92_dedup",
        source: src("s1", "initial", "Need a contact form."),
        draft: {
          projectTitle: "Site",
          items: [
            {
              tempId: "i1",
              title: "Contact form",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["Need a contact form."],
              linkedDecisionTempIds: [],
            },
          ],
          decisions: [],
          dependencies: [],
          recommendations: [],
        },
        now: NOW,
      })
    ).value;
    const res = unwrap(validateProjectState(created));
    expect(new Set(res.warnings).size).toBe(res.warnings.length);
  });

  it("produces human-readable revision summaries without raw proposal/source IDs", () => {
    const created = unwrap(
      createProjectState({
        projectId: "proj_e92_rev",
        source: src("s0", "initial", "Need a restaurant website."),
        draft: {
          projectTitle: "Bistro",
          items: [
            {
              tempId: "i1",
              title: "Restaurant website",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["Need a restaurant website."],
              linkedDecisionTempIds: [],
            },
          ],
          decisions: [],
          dependencies: [],
          recommendations: [],
        },
        now: NOW,
      })
    ).value;

    const proposal = unwrap(
      buildProposalFromReply({
        project: created,
        source: src("reply-uuid-12345", "reply", "Also add a contact form."),
        proposalId: "prop-uuid-99999",
        replyDraft: {
          summary: "Added contact form",
          newItems: [
            {
              tempId: "ni1",
              title: "Contact form",
              description: "",
              commitment: "confirmed",
              specStatus: "actionable",
              evidenceQuotes: ["Also add a contact form."],
              linkedDecisionTempIds: [],
            },
          ],
          itemUpdates: [],
          decisionResolutions: [],
          newDecisions: [],
          newRecommendations: [],
        },
      })
    ).value;

    const next = unwrap(
      applyProposal({
        project: created,
        proposal,
        now: NOW,
        revisionId: "rev_apply",
      })
    ).value;

    const rev = next.revisions[next.revisions.length - 1]!;
    expect(rev.summary).toBe("Applied 1 change from client reply (1 item added).");
    expect(rev.summary).not.toContain("prop-uuid-99999");
    expect(rev.summary).not.toContain("reply-uuid-12345");
    // Underlying audit IDs remain intact.
    expect(rev.sourceId).toBe("reply-uuid-12345");
    expect(rev.changes.length).toBe(1);
  });
});
