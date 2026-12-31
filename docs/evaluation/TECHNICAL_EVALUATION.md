# BriefReady — Final Technical Evaluation Report (E8.1)

- **Evaluated Benchmark Commit**: `8ed7b35` (`8ed7b35f935e5790ba85acfa6b66e678f83c9791`, post-PR #10)
- **Post-Benchmark Improved Commit (`main`)**: `3d06140` (post-PR #14: E7.1 `3722657` + E7.2 `81bb108`)
- **Important Distinction**: **All live comparative benchmark scores below apply strictly to commit `8ed7b35`.** Post-benchmark corrections merged at `3d06140` are verified through deterministic regression tests (`164/164` passing) and have **not** been re-evaluated in a new live AI benchmark run.
- **Model & Parameters**: Groq `openai/gpt-oss-120b` (`reasoning_effort: "low"`, timeout `25,000 ms`, max 1 retry on HTTP `400`/invalid JSON, `temperature` and `max_tokens` omitted for both arms).
- **Machine-Readable Data**: [`metrics.json`](metrics.json)

---

## 1. Evaluation Objectives & Methodology

BriefReady combines LLM semantic extraction with deterministic evidence verification, authoritative project state, human oversight, and controlled scope evolution (`ClarifyLoop`, `DecisionGraph`, `ScopeGuard`). To evaluate it rigorously against conventional prompting without confirmation bias, we executed a three-part benchmark (`e6.1d-v3`):

- **Eval A — Same-Model, Equal-Call Comparison**:
  - **Arm A (Standalone AI)**: Strong, competitive structured-JSON prompting (`baseline_prompt.v3.md`) using the exact same model, reasoning effort, timeout, and retry budget, receiving full verbatim conversation history + prior JSON across multi-turn cases.
  - **Arm B (BriefReady Integrated)**: Actual local production endpoints (`POST /api/analyse`, `POST /api/reply`), mechanical `applyProposal` execution with zero manual edits or manufactured evidence, and deterministic `compileArtifacts`.
  - **Corpus**: 13 frozen synthetic cases, 20 scheduled turns per arm (11 held-out cases / 16 turns; 2 regression cases / 4 turns). Total outbound provider budget: `40` minimum calls, `60` hard cross-process cap (`40/60` used, `0` retries, `0` failures, `15s` pacing).
  - **Blinding & Grader Disclosure**: All `40` per-turn outputs were rendered anonymously (`SAMPLE-XXXXXX — Case <ID>, Turn <t>/<total>`) with system identities, internal IDs, and schema keys stripped. **Partially blinded AI-assisted semantic grading** was performed by two evaluators familiar with the project (who could occasionally recognize formatting patterns despite stripped labels) and reconciled before opening `unblinding_key_40.json` (verified `1:1` across all 40 samples).
- **Eval B — Raw AI → Adapter → Engine Intervention Audit**:
  - Captured raw pre-`dropNulls` Groq completion JSON via non-invasive Node.js `--import capture-preload.mjs` (`0` extra provider calls, `0` credential leaks).
  - Traced all `20` Arm B turns (`13` `extraction`, `7` `reply_changes`) separating `ENGINE_DRIVEN` interventions from `AI_ADAPTER_PREPROCESSING` (`src/lib/ai/tidy.ts` & `src/lib/ai/propose.ts`) and `PROMPT_OR_MODEL_DRIVEN` outputs.
- **Eval C — Controlled Deterministic Architectural Demonstrations**:
  - Verified deterministic guarantees with `0` AI calls across `tests/engine/{e54d,dependencies,adversarial}.test.ts` (**25 / 25 tests passing**).

---

## 2. Same-Model Comparative Benchmark Results (Commit `8ed7b35`)

Pooled exact numerators and denominators (never averaged percentages). No arbitrary composite score is reported.

### Full Corpus (13 cases, 20 turns/arm)

| Metric | Standalone AI (Arm A) | BriefReady (Arm B) | Δ (B − A) | Direction |
| --- | ---: | ---: | ---: | --- |
| `ReqComm` | `63/63 (100.0%)` | `61/63 (96.8%)` | `-3.2 pp` | Higher better |
| `Unsupp` | `1/66 (1.5%)` | `2/62 (3.2%)` | `+1.7 pp` | Lower better |
| `ExclLeak` | `0/19 (0.0%)` | `1/19 (5.3%)` | `+5.3 pp` | Lower better |
| `Uncert` | `9/11 (81.8%)` | `9/11 (81.8%)` | `+0.0 pp` | Higher better |
| **`ReqDec`** | **`13/28 (46.4%)`** | **`22/28 (78.6%)`** | **`+32.2 pp`** | Higher better |
| `RedundQ` | `1/42 (2.4%)` | `6/82 (7.3%)` | `+4.9 pp` | Lower better |
| **`CompQ`** | **`3/42 (7.1%)`** | **`21/82 (25.6%)`** | **`+18.5 pp`** | Lower better |
| `EvidRel` (Strict) | `105/106 (99.1%)` | `98/106 (92.5%)` | `-6.6 pp` | Higher better |
| `EvidRel` (Lineage-Aware) | `105/106 (99.1%)` | `103/106 (97.2%)` | `-1.9 pp` | Higher better |
| `ArtCons` (Case-Level) | `12/13 (92.3%)` | `11/13 (84.6%)` | `-7.7 pp` | Higher better |
| `MTTrans` | `15/16 (93.8%)` | `14/16 (87.5%)` | `-6.3 pp` | Higher better |

### Split Breakdowns

- **Held-Out Split (11 cases, 16 turns/arm)**:
  - `ReqDec`: **`19/24 (79.2%)`** vs. `12/24 (50.0%)` (**`+29.2 pp`**)
  - `ReqComm`: `52/54 (96.3%)` vs. `54/54 (100.0%)` (`-3.7 pp`)
  - `CompQ`: `17/68 (25.0%)` vs. `3/37 (8.1%)` (`+16.9 pp`)
  - `RedundQ`: `6/68 (8.8%)` vs. `1/37 (2.7%)` (`+6.1 pp`)
  - `EvidRel` (Strict / Lineage-Aware): `81/87 (93.1%)` / `84/87 (96.6%)` vs. `93/94 (98.9%)`
  - `MTTrans`: `10/12 (83.3%)` vs. `12/12 (100.0%)` (`-16.7 pp`)
- **Regression Split (2 cases, 4 turns/arm)**:
  - `ReqDec`: **`3/4 (75.0%)`** vs. `1/4 (25.0%)` (**`+50.0 pp`**)
  - `MTTrans`: **`4/4 (100.0%)`** vs. `3/4 (75.0%)` (**`+25.0 pp`**)
  - `EvidRel` (Lineage-Aware), `ReqComm`, `Unsupp`, `ExclLeak`, `Uncert`, `RedundQ`, `ArtCons`: tied (`100%` / `0%`).
  - `CompQ`: `4/14 (28.6%)` vs. `0/5 (0.0%)` (`+28.6 pp`).

### Disputed `EvidRel` Denominator Reconciliation (Provisional)

Two explicit E6.4 overrides omitted 1 rendered quote from the denominator. Both disputed scores remain marked **provisional** (not finalized) without silently altering subjective judgments:

- **`SAMPLE-EFDDB8` (`H10` T1, Arm B) — provisional `13/14`**: Actual rendered quotes = **`15`** (`5` confirmed + `2` tentative + `3` exclusions + `5` open questions).
- **`SAMPLE-782034` (`H10` T1, Arm A) — provisional `7/7`**: Actual rendered quotes = **`8`** (`4` confirmed + `1` tentative + `2` exclusions + `1` open question; exclusion quotes contain ellipses `"..."`).

---

## 3. Observed Structural & Architectural Results

*These metrics reflect **observed results on the 13-case / 20-turn benchmark and deterministic test suite** — not universal mathematical guarantees across arbitrary unseen inputs.*

| Metric | Arm A | Arm B |
| --- | ---: | ---: |
| `scheduled_turn_completion` | `20/20 (100.0%)` | `20/20 (100.0%)` |
| `complete_case_completion` | `13/13 (100.0%)` | `13/13 (100.0%)` |
| **`verbatim_quote_existence`** | **`74/76 (97.4%)`** | **`82/82 (100.0%)`** |
| `missing_evidence_rate` | `0/63 (0.0%)` | `0/60 (0.0%)` |
| `history_retention` (structured source array) | `N/A` *(no `sources[]` schema)* | **`7/7 (100.0%)`** |

*Observed BriefReady-only architectural properties (measured independently, not pooled into Arm A ratios):*
- Exact UTF-16 offset integrity (`source.text.slice(start, end) === quote`): **`82/82 (100.0%)`**
- Canonical reference integrity: **`20/20 (100.0%)`**
- Exact raw source preservation: **`20/20 (100.0%)`**
- Structured `pendingChange` records linked: **`2`** (`H12`, `R2`)
- Eval C controlled deterministic demonstrations: **`25/25` passing** (`0` AI calls).

---

## 4. Token Consumption & Latency Trade-Offs

| Arm | Calls | Prompt Tokens | Completion Tokens | Total Tokens | Total Latency | Avg Latency |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Standalone AI (Arm A) | 20 | `19,705` | `12,950` | **`32,655`** | `27,300 ms` | **`1,365 ms`** |
| BriefReady (Arm B) | 20 | `37,504` | `14,817` | **`52,321`** | `28,857 ms` | **`1,443 ms`** |

- BriefReady consumed **`+60.2%` total tokens** (`52,321` vs. `32,655`, driven by `~1.9×` prompt tokens from structured state/schema serialization) with **`+5.7%` average provider latency overhead** (`1,443 ms` vs. `1,365 ms`, `+78 ms`/call).

---

## 5. Eval B — Intervention Audit & Root-Cause Analysis

Across all `20` Arm B calls (`13` `extraction` + `7` `reply_changes`), `0` items were dropped by evidence verification and `42` domain-template decisions were added deterministically.

> **Counting Caveat**: Intervention counts below are **descriptive event counts with different counting granularities** (e.g., individual template decisions, individual field mutations, and turn-level canonicalization passes). They must **not** be summed or interpreted as a net accuracy score.

| Intervention Category | Total | `ENGINE_DRIVEN` | `AI_ADAPTER_PREPROCESSING` | `PROMPT_OR_MODEL_DRIVEN` / `MIXED` |
| --- | ---: | ---: | ---: | ---: |
| `BENEFICIAL_INTERVENTION` | **25** | 23 *(18 template decisions aiding `ReqDec`, 3 `pendingChange` ops, 2 `reviewFlags`)* | 2 *(`H12` T2 & `R2` T2 `valueOnly` stripping)* | 0 |
| `HARMFUL_INJECTION_OR_MUTATION` | **24** | 24 *(23 compound template additions, 1 redundant `H9` `ordering_method`)* | 0 | 0 |
| `HARMFUL_DISCARD` | **1** | 0 | 1 *(`H12` T3 `tidy.ts:46` numeric-only match)* | 0 |
| `NEUTRAL_CANONICALIZATION` | **20** | 20 *(1 canonicalization/UTF-16 pass per turn)* | 0 | 0 |
| `UNRESOLVED_RAW_DEFECT` | **7** | 0 | 0 | 7 *(4 `PROMPT_OR_MODEL_DRIVEN`, 3 `MIXED`)* |

### Key Root Causes Identified

1. **`H12` caption withdrawal lost (`MIXED` — `PROMPT_OR_MODEL_DRIVEN` T2 + `AI_ADAPTER_PREPROCESSING` T3)**: T2 raw AI omitted `"dropping captions"`; T3 raw AI *correctly* dropped captions, but `src/lib/ai/tidy.ts:46` compared only extracted digits (`"3 10" === "3 10"`), discarded the valid update, and applied the stale T2 `pendingChange`.
2. **`H6` conflicting budget marked `confirmed` (`MIXED`)**: Raw AI emitted `INR 25,000` (`confirmed`) alongside `INR 40,000` (`tentative`) linked to open conflict `dec_1`; engine at `8ed7b35` lacked a conflict-linked budget guard.
3. **`H9` redundant ordering question (`ENGINE_DRIVEN`)**: `website.ordering_method` fired on `"Bookings handled via online payment checkout"` despite checkout already settling ordering.
4. **Compound template questions (`ENGINE_DRIVEN`)**: `23` multi-part template additions drove `CompQ` to `25.6%`.
5. **Stale recommendations after exclusions (`H7`, `H9`, `MIXED`)**: Payment-processing and gallery recommendations remained unmarked after explicit exclusions/supersessions.
6. **`H7` compressed store / title overwrite (`PROMPT_OR_MODEL_DRIVEN`)**: T1 omitted separate product-page/order items; T2 folded exclusion text into `item_1.title`.

---

## 6. Post-Benchmark Corrections (Commit `3d06140`, PR #14)

**Status: Verified via deterministic regression tests only — NOT re-benchmarked with live AI calls.**

| Area | Commit / File | Fix Summary |
| --- | --- | --- |
| Conflicting budget safeguard (`H6`) | `3722657` (`shared.ts`, `state.ts`, `compiler.ts`) | `getBudgetConflictStatus` (`unresolved` / `superseded` / `none`) flags competing budget commitments, excludes unresolved/losing amounts from `checklist` even after ordinary review, promotes evidence-backed winning budget (`INR 40,000`), and isolates manual resolutions lacking client evidence. |
| Resolved ordering-method suppression (`H9`) | `3722657` (`gaps.ts`) | Suppresses `website.ordering_method` when confirmed evidence establishes checkout, WhatsApp, or telephone ordering (preserves excluded/tentative/historical triggers). |
| Atomic context-gated templates | `3722657` (`domains.ts`) | Refined 7 compound templates to concise atomic questions and added context-gated `video.licensing_ownership`, `video.resolution`, `design.initial_concepts`, and `general.builder_responsibilities`. |
| Stale recommendation warnings (`H7`, `H9`) | `3722657` (`compiler.ts`) | Non-mutating `findStaleRecommendationWarnings` emits `warnings[]` and `[needs review against updated scope]` without dismissing records or using broad keyword matching. |
| Duplicate detection fix (`H12`) | `81bb108` (`src/lib/ai/tidy.ts:46`) | Requires matching both digits and normalized wording (`numbers && wording`), verified with full `H12` replay test in `tests/ai/pendingChange.test.ts`. |

Verification on `3d06140`: **`npm test` 29/29 files (164/164 tests)**, `typecheck` PASS, `lint` PASS (0 errors, 2 pre-existing warnings), `next build` PASS.

---

## 7. Experimental Limitations & Unavailable Measurements

- Single underlying model (`openai/gpt-oss-120b`), single run per case, small sample size (13 cases / 20 turns/arm) — **no statistical significance claims**.
- **Partially blinded AI-assisted semantic grading** by two evaluators familiar with the project; residual pattern recognition cannot be ruled out.
- **No post-benchmark live comparative scores** for `3d06140` — post-benchmark fixes are regression-verified only, and upstream prompt/model behaviors (e.g., `H7` store compression, `H10` raw redundant manager-role question) were not modified in PR #14.
- Two explicit E6.4 `EvidRel` overrides (`SAMPLE-EFDDB8`, `SAMPLE-782034`) remain **provisional** because each denominator differs by `-1` from raw rendered quote counts (Section 2).
- `Arm A` has no structured `sources[]` array, so automated `history_retention` is `N/A`.
- Automated React DOM / browser E2E tests for Khyati's unmerged frontend branch are not yet executed.

---

## 8. Reproducibility Instructions (Repository Relative Paths)

All frozen methodology documents and portable harness scripts are stored under `./docs/evaluation/`:
- **Spec / Prompt / Corpus / Rubric**: [`BENCHMARK_SPEC.v3.md`](BENCHMARK_SPEC.v3.md), [`baseline_prompt.v3.md`](baseline_prompt.v3.md), [`corpus.v3.json`](corpus.v3.json), [`SCORING_RUBRIC.v3.md`](SCORING_RUBRIC.v3.md).
- **Results**: [`RESULTS_SUMMARY.md`](RESULTS_SUMMARY.md), [`metrics.json`](metrics.json).
- **Portable Harness**: `./docs/evaluation/harness/` (`launch.mjs`, `runner.mjs`, `live-bindings.mjs`, `capture-preload.mjs`, `blind-render.mjs`, `dry-run.mjs`, `validate-harness.mjs`, `validate-e62b.mjs`).
- **Offline validation** (zero external AI requests):
  - `node ./docs/evaluation/harness/validate-harness.mjs`
  - `node ./docs/evaluation/harness/validate-e62b.mjs`
  - `node ./docs/evaluation/harness/dry-run.mjs .`
- **Regression verification** at `3d06140`: `npm test && npm run typecheck && npm run lint && npm run build`.
- **Live benchmark launch template** (requires `GROQ_API_KEY` in environment and explicit approval before making external calls):
  - Server: `BENCHMARK_CAPTURE_LOG=./runs/<run>/capture.jsonl BENCHMARK_BUDGET_FILE=./runs/<run>/shared_budget.jsonl BENCHMARK_BUDGET_CAP=60 BENCHMARK_CAPTURE_SOURCE=server NODE_OPTIONS="--import ./docs/evaluation/harness/capture-preload.mjs" npm run start`
  - Runner: `node ./docs/evaluation/harness/launch.mjs --repo . --corpus ./docs/evaluation/corpus.v3.json --out ./runs/<run> --base-url http://127.0.0.1:3000 --budget-file ./runs/<run>/shared_budget.jsonl --budget-cap 60 --pacing-ms 15000 --mode live --confirm-live`

*Note: Raw provider captures (`capture.jsonl`, `raw_responses.jsonl`) and run snapshots are intentionally excluded from Git.*
