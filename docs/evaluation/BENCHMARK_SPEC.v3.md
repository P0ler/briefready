# BriefReady E6.1D — Benchmark Specification (`e6.1d-v3`)

- **Evaluated commit**: `8ed7b35` (`8ed7b35f935e5790ba85acfa6b66e678f83c9791`, `origin/main` after PR #10 merge).
- **Model**: Groq `openai/gpt-oss-120b` (`reasoning_effort: "low"`, timeout `25000 ms`, max 1 retry).
- **Corpus**: [`corpus.v3.json`](corpus.v3.json) — **13 frozen cases, 20 turns per arm = 40 minimum provider calls, 60 hard outbound provider-call cap** (including retries).
- **Status**: **All 13 cases frozen** (`H1`–`H7`, `H9`–`H12`, `R1`, `R2`). **Zero external AI requests executed yet.**

## 1. Three Complementary Evaluations

- **Eval A — Product vs. Baseline**: Same-model, same-budget structured prompting ([`baseline_prompt.v3.md`](baseline_prompt.v3.md)) vs. actual integrated endpoints (`POST /api/analyse`, `POST /api/reply`).
- **Eval B — Engine Intervention Audit**: Captures actual raw Groq completion JSON via [`harness/capture-preload.mjs`](harness/capture-preload.mjs) (Node `--import` `globalThis.fetch` hook — zero production edits, zero extra provider calls, `Authorization` headers stripped). Classifies each intervention as: `BENEFICIAL_INTERVENTION`, `HARMFUL_INJECTION_OR_MUTATION`, `HARMFUL_DISCARD`, `NEUTRAL_CANONICALIZATION`, or `UNRESOLVED_RAW_DEFECT`. Causal attribution: `ENGINE_DRIVEN`, `AI_ADAPTER_PREPROCESSING` (`tidyReply` / `proposeReply` in `src/lib/ai/{tidy,propose}.ts`), `PROMPT_OR_MODEL_DRIVEN`, `MIXED`, `UNDETERMINED`.
- **Eval C — Controlled Deterministic Demonstrations**: Reuses verified automated test cases (`tests/engine/e54d.test.ts`, `tests/engine/dependencies.test.ts`, `tests/engine/adversarial.test.ts`) to demonstrate exact UTF-16 span integrity, cycle detection, stale-version rejection, and `pendingChange` gating independent of LLM variance.

## 2. Metrics, Denominators & Blinding

All metrics report exact fractions (`numerator / denominator`) alongside percentages; zero denominators report `N/A` (never `100%`).

- **Automated structural**: `scheduled_turn_completion`, `complete_case_completion`, `verbatim_quote_existence`, `missing_evidence_rate`, `exclusion_leakage`, `history_retention`.
- **BriefReady-only architectural guarantees**: exact UTF-16 offset integrity, canonical reference integrity, source preservation, atomic transaction integrity, structured `pendingChange` linkage.
- **Human semantic (blind-rendered via [`harness/blind-render.mjs`](harness/blind-render.mjs))**: `required_commitment_recall`, `unsupported_commitment_rate`, `uncertainty_preservation`, `required_decision_recall`, `redundant_question_rate`, `compound_question_rate`, `semantic_evidence_relevance`, `semantic_artifact_consistency`, `multi_turn_transition_correctness`.
- Grader involvement acknowledged; blinding removes identifying metadata while preserving exact wording, omissions, duplicates, and contradictions.

## 3. Multi-Turn Execution & Failure Policy

- **Arm B**: Applies valid reply proposals mechanically via `applyProposal` without manual correction; never manufactures confirmation evidence or manually resolves `pendingChange`. Every automatic transition is logged.
- **Arm A**: Passes full prior client history + prior Arm A JSON verbatim without manual correction.
- **Failure classes**: `PROVIDER_ERROR`, `TIMEOUT`, `FORMAT_ERROR`, `VALIDATION_ERROR`, `BLOCKED_BY_PRIOR_TURN`. Never fabricate scores for missing outputs. Honor `Retry-After` on HTTP `429`. Hard cap: **60 outbound provider calls total**.
