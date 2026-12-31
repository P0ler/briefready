# Contracts

Short reference. The Zod schemas in [src/lib/contracts](../src/lib/contracts) are the source of truth.

## Data model

One `ProjectState` (`schemaVersion: 1`) holds the whole project.

| Part | What it holds |
|---|---|
| `sources` | The first message and each applied reply, unchanged |
| `items` | Points: `commitment` (confirmed, tentative, excluded), `lifecycle` (active, inactive, superseded), `reviewStatus` (pending, reviewed), `provenance` (client-quoted, builder-edited), `evidence`, `specStatus` |
| `decisions` | Questions: `impact` (quote-blocking, effort-shaping, detail), `status` (open, resolved, deactivated), `options`, `answer` |
| `dependencies` | When an answer equals (or does not equal) an option: activate, deactivate or reopen targets. They come from the checklists |
| `recommendations` | AI suggestions: pending, accepted or dismissed |
| `reviewFlags` | Things to check, such as hedged wording or a set-aside claim |
| `revisions` | One entry per change, with a `version` number on the project (last 500 kept) |

`Evidence` is `{ sourceId, quote, start, end }`. Offsets are UTF-16, end exclusive, as in `String.slice`.

`StateChange` is one of `add-item`, `replace-item`, `update-item`, `update-decision`, `update-recommendation`. A `ChangeProposal` carries the reply source, the changes and the `baseVersion` it was made against.

`ProjectArtifacts` (brief, checklist, questions, exclusions) is built from the state and not stored.

## API

| Route | Body | `data` on success |
|---|---|---|
| `POST /api/analyse` | `{ text }` | `{ project, warnings }` |
| `POST /api/reply` | `{ project, reply }` | `{ proposal, warnings }` |

- Success: `{ success: true, data }`. `warnings` is currently always empty.
- Failure: `{ success: false, error: { code, message, retryable } }`.
- Codes: `INVALID_INPUT` 400, `INPUT_TOO_LONG` 413, `NOT_PROJECT_REQUEST` 422, `RATE_LIMITED` 429, `PROVIDER_ERROR` 502, `INVALID_AI_OUTPUT` 502, `TIMEOUT` 504, `INTERNAL_ERROR` 500.
- Limits: 5,000 characters per message or reply; 10 requests per minute per IP, counted in memory.

The AI returns a narrower shape (`ExtractionDraft` or `ReplyDraft`) with no IDs, offsets, times or approval status. Code adds those.

## Choices where the design was open

- A target of any `activate` effect starts off. Everything else starts on. If one rule activates a target and another deactivates it, deactivate wins.
- Only a resolved decision can satisfy a condition, including "not equals".
- AI points start `pending`. They count as agreed only when reviewed, active, confirmed and backed by a quote. The screen may already label a pending point Confirmed, marked "Needs your check".
- A requirement whose quote is not found does not become a point. It is listed as set aside.
- The builder's answer to a question is a note, not client confirmation.
- Approving a reply change counts as reviewing it. A replaced point is kept as superseded.
- A proposal made against an older `version` is refused.
- The AI supplies no dependencies.
