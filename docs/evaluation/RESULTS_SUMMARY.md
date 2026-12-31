# BriefReady — Evaluation Results Summary

- **Benchmark Commit**: `8ed7b35` | **Model**: Groq `openai/gpt-oss-120b` (same-model, equal-call comparison)
- **Scale**: 13 frozen cases, 20 turns/arm (`40/60` provider calls, `0` retries, `0` failures)
- **Grading Note**: Partially blinded AI-assisted semantic grading by two evaluators familiar with the project.
- **Post-Benchmark Main**: `3d06140` (PR #14 — targeted fixes verified by `164/164` deterministic regression tests; **not** re-benchmarked live)

## Headline Comparative Results (Commit `8ed7b35`)

| Metric | Standalone AI (Arm A) | BriefReady (Arm B) | Δ (B − A) |
| --- | ---: | ---: | ---: |
| **Clarification recall (`ReqDec`)** | `13/28 (46.4%)` | **`22/28 (78.6%)`** | **`+32.2 pp`** |
| **Verbatim quote existence** | `74/76 (97.4%)` | **`82/82 (100.0%)`** | **`+2.6 pp`** |
| **Commitment recall (`ReqComm`)** | `63/63 (100.0%)` | `61/63 (96.8%)` | `-3.2 pp` |
| **Unsupported commitments (`Unsupp`, lower better)** | `1/66 (1.5%)` | `2/62 (3.2%)` | `+1.7 pp` |
| **Exclusion leakage (`ExclLeak`, lower better)** | `0/19 (0.0%)` | `1/19 (5.3%)` | `+5.3 pp` |
| **Uncertainty preservation (`Uncert`)** | `9/11 (81.8%)` | `9/11 (81.8%)` | `+0.0 pp` |
| **Evidence relevance (Lineage-aware)** | `105/106 (99.1%)` | `103/106 (97.2%)` | `-1.9 pp` |
| **Evidence relevance (Strict)** | `105/106 (99.1%)` | `98/106 (92.5%)` | `-6.6 pp` |
| **Compound questions (`CompQ`, lower better)** | **`3/42 (7.1%)`** | `21/82 (25.6%)` | `+18.5 pp` |
| **Redundant questions (`RedundQ`, lower better)** | `1/42 (2.4%)` | `6/82 (7.3%)` | `+4.9 pp` |
| **Case-level consistency (`ArtCons`)** | `12/13 (92.3%)` | `11/13 (84.6%)` | `-7.7 pp` |
| **Multi-turn transitions (`MTTrans`)** | `15/16 (93.8%)` | `14/16 (87.5%)` | `-6.3 pp` |

*Disputed `EvidRel` scores remain **provisional** (not finalized): `SAMPLE-EFDDB8` (`13/14` override vs. `15` rendered quotes), `SAMPLE-782034` (`7/7` override vs. `8` rendered quotes).*

## Observed Architectural Results (BriefReady Only)

*Observed on this 13-case / 20-turn evaluation and deterministic test suite, not universal guarantees across arbitrary inputs:*

- Exact UTF-16 offset integrity: **`82/82 (100.0%)`**
- Canonical reference integrity: **`20/20 (100.0%)`**
- Verbatim raw source preservation: **`20/20 (100.0%)`** (`7/7` multi-turn history retained)
- Structured `pendingChange` workflows linked: **`2`**
- Eval C deterministic demos: **`25/25` passing** (`0` AI calls)

## Cost & Latency Overhead

- **Total tokens**: Arm A `32,655` (`19,705` prompt / `12,950` completion) vs. Arm B `52,321` (`37,504` prompt / `14,817` completion) → **`+60.2%` total token overhead**
- **Average provider latency**: Arm A `1,365 ms` vs. Arm B `1,443 ms` → **`+5.7%` latency overhead** (`+78 ms`/call)

## Key Eval B Findings & Post-Benchmark Corrections (`3d06140`)

*Eval B counts are descriptive events with different granularities, not a net accuracy score.*

- **Regression-verified fixes in PR #14** (not re-run in a live comparative benchmark):
  - `H12` `tidyReply` numeric-only match dropping caption withdrawal (`src/lib/ai/tidy.ts:46`).
  - `H6` conflicting budget released into agreed deliverables after ordinary review (`shared.ts`, `state.ts`, `compiler.ts`).
  - `H9` redundant `website.ordering_method` after explicit checkout (`gaps.ts`).
  - 7 compound domain templates refined with context-gated atomic follow-ups (`domains.ts`).
  - `H7`/`H9` stale recommendation warnings after exclusions/supersessions (`compiler.ts`).
- **Not modified in PR #14**: Upstream model/prompt behaviors such as `H7` store compression and `H10` raw redundant manager-role question remain open items for prompt tuning.
- **Key Takeaway**: On this 13-case single-model run, deterministic gap detection drove a **`+32.2 pp`** clarification-recall gain and **`100.0%`** verbatim/UTF-16 evidence integrity, while exposing concrete trade-offs in compound questions (`+18.5 pp`), token overhead (`+60.2%`), adapter deduplication, and conflict handling.

See [`TECHNICAL_EVALUATION.md`](TECHNICAL_EVALUATION.md) and [`metrics.json`](metrics.json) for full details.
