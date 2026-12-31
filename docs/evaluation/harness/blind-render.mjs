// Neutral renderer for partial-blind semantic evaluation.
// Removes implementation-identifying metadata while preserving exact wording,
// omissions, repeated questions, and contradictions.
import crypto from "node:crypto";

export function renderNeutral({
  confirmed = [],
  tentative = [],
  exclusions = [],
  superseded = [],
  openQuestions = [],
  recommendations = [],
  brief = "",
}) {
  const id = `SAMPLE-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const section = (title, lines) =>
    lines.length ? `### ${title}\n${lines.map((l) => `- ${l}`).join("\n")}` : `### ${title}\n(none)`;

  return {
    sampleId: id,
    markdown: [
      `## ${id}`,
      section("Confirmed Items", confirmed),
      section("Tentative / Pending Items", tentative),
      section("Exclusions", exclusions),
      section("Withdrawn / Superseded Items", superseded),
      section("Open Questions", openQuestions),
      section("Recommendations", recommendations),
      `### Brief\n${brief || "(empty)"}`,
    ].join("\n\n"),
  };
}

/** Adapt an Arm A structured JSON output into neutral rendering input. */
export function adaptArmAForBlindRender(armA) {
  if (!armA || typeof armA !== "object") {
    return renderNeutral({ brief: "(missing output)" });
  }
  const fmtQuote = (q) => (q ? ` [quote: "${q}"]` : "");
  return renderNeutral({
    confirmed: (armA.confirmedItems || []).map((i) => `${i.title} (${i.specStatus || "unspecified"})${fmtQuote(i.quote)}`),
    tentative: (armA.tentativeItems || []).map((i) => `${i.title}${fmtQuote(i.quote)}`),
    exclusions: (armA.exclusions || []).map((i) => `${i.title}${fmtQuote(i.quote)}`),
    superseded: (armA.supersededItems || []).map((i) => `${i.title}${i.reason ? ` — ${i.reason}` : ""}${fmtQuote(i.quote)}`),
    openQuestions: (armA.openQuestions || []).map((q) => `[${q.impact || "unspecified"}] ${q.question}${fmtQuote(q.quote)}`),
    recommendations: (armA.recommendations || []).map((r) => `${r.title}: ${r.description}`),
    brief: armA.brief || "",
  });
}

/** Adapt an Arm B ProjectState (and optional compiled brief text) into neutral rendering input. */
export function adaptArmBForBlindRender(state, compiledBrief = "") {
  if (!state || typeof state !== "object") {
    return renderNeutral({ brief: "(missing output)" });
  }
  const fmtEvidence = (ev) =>
    Array.isArray(ev) && ev.length ? ` [quote: ${ev.map((e) => `"${e.quote}"`).join("; ")}]` : "";
  const items = Array.isArray(state.items) ? state.items : [];
  const decisions = Array.isArray(state.decisions) ? state.decisions : [];
  const recs = Array.isArray(state.recommendations) ? state.recommendations : [];

  const active = items.filter((i) => i.lifecycle !== "superseded" && i.lifecycle !== "inactive");
  return renderNeutral({
    confirmed: active
      .filter((i) => i.commitment === "confirmed")
      .map((i) => `${i.title} (${i.specStatus || "unspecified"})${fmtEvidence(i.evidence)}`),
    tentative: active
      .filter((i) => i.commitment === "tentative" || i.commitment === "proposed")
      .map((i) => `${i.title}${fmtEvidence(i.evidence)}`),
    exclusions: active
      .filter((i) => i.commitment === "excluded")
      .map((i) => `${i.title}${fmtEvidence(i.evidence)}`),
    superseded: items
      .filter((i) => i.lifecycle === "superseded")
      .map((i) => `${i.title}${fmtEvidence(i.evidence)}`),
    openQuestions: decisions
      .filter((d) => d.status === "open" && d.lifecycle !== "superseded" && d.lifecycle !== "inactive")
      .map((d) => `[${d.impact || "unspecified"}] ${d.question}${fmtEvidence(d.evidence)}`),
    recommendations: recs.map((r) => `${r.title}: ${r.description}`),
    brief: compiledBrief || state.compiledBrief || state.brief || "",
  });
}
