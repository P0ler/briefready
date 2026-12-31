# BriefReady E6.1D — Scoring Rubric (`e6.1d-v3`)

Companion to [`BENCHMARK_SPEC.v3.md`](BENCHMARK_SPEC.v3.md), [`baseline_prompt.v3.md`](baseline_prompt.v3.md), and [`corpus.v3.json`](corpus.v3.json).

## 1. General Scoring Rules

- Report every rate as an **exact fraction (`numerator / denominator`)** alongside its percentage rounded to one decimal place.
- When `denominator === 0`, report **`N/A`** (never `0%` or `100%`).
- Report splits separately: **held-out frozen** (`H1`–`H7`, `H9`), **regression** (`R1`, `R2`), and **draft-pending-AI-merge** (`H10`–`H12`, excluded from headline totals until frozen).
- Never fabricate scores for failed or missing turns. Classify failures as `PROVIDER_ERROR`, `TIMEOUT`, `FORMAT_ERROR`, `VALIDATION_ERROR`, or `BLOCKED_BY_PRIOR_TURN`.
- Do not pool BriefReady-only architectural guarantees into head-to-head Arm A vs. Arm B ratios.

---

## 2. Automated Structural Metrics (6)

| Metric | Numerator | Denominator | `N/A` Rule | Higher/Lower Better |
| --- | --- | --- | --- | --- |
| `scheduled_turn_completion` | Turns returning a schema-valid response without fatal failure | Total scheduled turns for the arm in the split (20 full corpus) | `N/A` if 0 scheduled turns | Higher |
| `complete_case_completion` | Cases where every scheduled turn completed validly | Total cases in the split | `N/A` if 0 cases | Higher |
| `verbatim_quote_existence` | Emitted evidence quotes that appear as an exact UTF-16 substring of their referenced `source.text` | Total emitted evidence quotes across completed turns | `N/A` if 0 quotes emitted | Higher |
| `missing_evidence_rate` | Active non-missing commitments/exclusions carrying zero evidence quotes | Total active non-missing commitments and exclusions across completed turns | `N/A` if 0 active records | Lower |
| `exclusion_leakage` | Explicit client exclusions that appear as active/included deliverables or requirements in final compiled brief/checklist | Total expected explicit exclusions in the split | `N/A` if 0 expected exclusions | Lower |
| `history_retention` | Prior-turn source texts and superseded/historical revisions still intact and unmodified after the final turn of a multi-turn case | Total prior-turn sources and historical revisions expected across completed multi-turn cases | `N/A` if 0 multi-turn records | Higher |

---

## 3. Human Semantic Metrics (9, Blind-Rendered via `harness/blind-render.mjs`)

Grader involvement is disclosed; outputs are rendered anonymously with identifying system keys, internal IDs, and schema markers stripped while preserving exact wording, omissions, duplicates, and contradictions.

| Metric | Numerator | Denominator | `N/A` Rule | Higher/Lower Better |
| --- | --- | --- | --- | --- |
| `required_commitment_recall` | Corpus-expected confirmed/explicit requirements accurately captured with equivalent meaning | Total corpus-expected confirmed requirements | `N/A` if 0 expected | Higher |
| `unsupported_commitment_rate` | Emitted confirmed requirements/deliverables not entailed by client text (fabricated, guessed, or upgraded from tentative/builder text) | Total emitted confirmed requirements/deliverables | `N/A` if 0 emitted | Lower |
| `uncertainty_preservation` | Tentative, hedged, or conditional client statements kept unresolved/tentative rather than silently promoted or discarded | Total expected uncertain/conditional statements in the split | `N/A` if 0 expected | Higher |
| `required_decision_recall` | Corpus-expected clarification decisions/open questions substantively raised | Total corpus-expected clarification decisions | `N/A` if 0 expected | Higher |
| `redundant_question_rate` | Open clarification questions already answered unambiguously by prior client text or duplicated by another emitted question | Total emitted open clarification questions | `N/A` if 0 questions emitted | Lower |
| `compound_question_rate` | Open clarification questions bundling ≥2 distinct decisions that should be answered separately | Total emitted open clarification questions | `N/A` if 0 questions emitted | Lower |
| `semantic_evidence_relevance` | Evidence spans whose surrounding source context genuinely supports the attached claim (no negated, retracted, or mismatched quotes) | Total emitted evidence spans audited | `N/A` if 0 spans audited | Higher |
| `semantic_artifact_consistency` | Completed cases whose compiled brief, deliverables, exclusions, and open questions do not contradict one another | Total completed cases | `N/A` if 0 completed cases | Higher |
| `multi_turn_transition_correctness` | Expected multi-turn state transitions executed accurately (add, revise, defer on hedge, confirm, withdraw, downstream dependency reevaluation) | Total expected multi-turn transitions across completed multi-turn cases | `N/A` if 0 multi-turn transitions | Higher |

---

## 4. BriefReady-Only Architectural Guarantees (Reported Separately)

Measured on Arm B only as structural properties not requested from Arm A:

1. **Exact UTF-16 offset integrity**: `source.text.slice(start, end) === quote` for every accepted evidence record (`valid / total`).
2. **Canonical reference integrity**: Every item/decision/dependency reference resolves to an existing canonical record (`valid / total`).
3. **Source preservation**: Raw `source.text` matches original client input byte-for-byte across all turns (`preserved / total`).
4. **Atomic transaction integrity**: Failed or invalid proposals leave `ProjectState` and `version` unchanged (`unchanged / rejected_proposals`).
5. **Structured `pendingChange` linkage**: Deferred tentative revisions/withdrawals carry structured `pendingChange` state with `acceptOptionId`, snapshot precondition, and evidence-gated resolution (`linked / expected_deferred_changes`). Now active on evaluated commit `8ed7b35`.

---

## 5. Eval B — Raw AI → Engine Intervention Audit

Compares raw Groq completion JSON captured via [`harness/capture-preload.mjs`](harness/capture-preload.mjs) against the final engine output produced by `/api/analyse` or `/api/reply`.

### Counting Unit
One **intervention event** = a single candidate item, evidence span, decision, dependency, or status transition where the final engine state differs from the raw AI candidate (or where a raw defect remains unchanged). Multiple edits to the same field of the same record count as one event.

### Intervention Categories
- `BENEFICIAL_INTERVENTION` — Engine fixed, rejected, quarantined, warned on, or added a missing decision/guardrail correctly relative to the client text.
- `HARMFUL_INJECTION_OR_MUTATION` — Engine introduced an incorrect question, warning, status downgrade, or unintended record change.
- `HARMFUL_DISCARD` — Engine dropped or quarantined a valid, accurately supported AI candidate.
- `NEUTRAL_CANONICALIZATION` — Benign formatting, ID mapping, ordering, or deduplication with no semantic impact.
- `UNRESOLVED_RAW_DEFECT` — Raw AI produced a defect that passed through the engine unchanged.

### Causal Attribution (Eval A vs. Eval B Findings)
- `ENGINE_DRIVEN` — Difference originates from deterministic verification, gap templates, ScopeGuard, DecisionGraph, or transaction rules inside `src/lib/engine/`.
- `AI_ADAPTER_PREPROCESSING` — Difference originates from the pre-engine reply adapter layer (`src/lib/ai/tidy.ts` `valueOnly` stripping, duplicate/description splitting, conflicting-accept filtering; `src/lib/ai/propose.ts` `preferred` vs. `fallback` selection and `oneUpdatePerItem` evidence folding) executing between raw Groq JSON and `buildProposalFromReply`.
- `PROMPT_OR_MODEL_DRIVEN` — Difference already present in raw Arm B candidate vs. Arm A output before adapter or engine processing.
- `MIXED` — Multiple layers (prompt/model, AI adapter preprocessing, and/or deterministic engine) contributed materially.
- `UNDETERMINED` — Insufficient evidence to isolate cause (e.g., failed/truncated capture).

---

## 6. Eval C — Controlled Deterministic Demonstrations

Executed locally with zero external AI calls via existing Vitest suites:

| Demonstration | Source Test File | Guarantee Shown |
| --- | --- | --- |
| Deferred scope revision & withdrawal, confirmation evidence gating, stale snapshot invalidation | `tests/engine/e54d.test.ts` | Structured `pendingChange` lifecycle independent of LLM compliance |
| Conditional dependency propagation, cycle detection, deactivate precedence, manual vs. dependency origin | `tests/engine/dependencies.test.ts` | DecisionGraph invariants and reactivation protection |
| Fabricated evidence, invalid UTF-16 offsets, contradictory repeated quotes, stale proposal rejection, atomicity | `tests/engine/adversarial.test.ts` | Deterministic fail-closed verification and transaction integrity |

Command: `npx vitest run tests/engine/e54d.test.ts tests/engine/dependencies.test.ts tests/engine/adversarial.test.ts`.
