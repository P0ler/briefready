# BriefReady Shared Contracts

Executable Zod schemas, inferred TypeScript types, API contracts, and deterministic engine interfaces live in `src/lib/contracts/` and are re-exported from `@/lib/contracts`.

## 1. Public Contract Exports

- `src/lib/contracts/project.ts`: `ProjectStateSchema`, `SourceSchema`, `EvidenceSchema`, `ItemSchema`, `DecisionSchema`, `DependencySchema`, `RecommendationSchema`, `ReviewFlagSchema`, `RevisionSchema`, `StateChangeSchema`, and inferred types.
- `src/lib/contracts/extraction.ts`: `ExtractionDraftSchema`, candidate schemas (`ExtractionItemCandidateSchema`, `ExtractionDecisionCandidateSchema`, `ExtractionDependencyCandidateSchema`, `ExtractionRecommendationCandidateSchema`), and inferred types.
- `src/lib/contracts/changes.ts`: `ChangeProposalSchema`, `ReplyDraftSchema`, re-exported `StateChangeSchema`, and inferred types.
- `src/lib/contracts/api.ts`: `AnalyseRequestSchema`, `AnalyseResponseSchema`, `ReplyRequestSchema`, `ReplyResponseSchema`, `ApiErrorCodeSchema`, `ApiErrorResponseSchema`, and inferred types.
- `src/lib/contracts/artifacts.ts`: `ProjectArtifactsSchema` and inferred types.
- `src/lib/contracts/engine.ts`: `DeterministicEngine` interface, `EngineResult<T>`, `EngineError`, `EngineErrorCode`, and input/output interfaces.
- `src/lib/contracts/index.ts`: Barrel export for all contracts.

## 2. Module Ownership & Integration Boundaries

- `src/lib/contracts/` & `tests/fixtures/`: Shared contracts (coordinated across team).
- `src/lib/engine/` & `src/lib/storage/`: Aditya (deterministic verification, state transitions, dependency propagation, artifact compilation, storage).
- `src/app/api/`, `src/lib/ai/`, `src/lib/server/`: Ashutosh (AI semantic extraction, API route handlers, server orchestration).
- `src/app/` (except `api/`) & `src/features/`: Khyati (frontend application and workflows).
- `src/components/ui/` & `src/styles/`: Sukrit (UI components and styling).

Contracts are environment-independent: no React, Next.js, browser APIs, environment variables, or AI provider SDKs.

## 3. AI Draft vs. Authoritative State vs. Change Proposal

- **`ExtractionDraft` / `ReplyDraft` (untrusted AI output)**: Uses temporary `tempId` references and verbatim `evidenceQuotes`. Cannot assign canonical IDs, UTF-16 offsets, project versions, revision history, or review status.
- **`ProjectState` (`schemaVersion: 1`, authoritative state)**: Holds canonical IDs, verified UTF-16 `Evidence` spans (`start` inclusive, `end` exclusive), separated `commitment`, `specStatus`, `lifecycle`, and `reviewStatus` fields, plus `revisions` and `reviewFlags`.
- **`ChangeProposal`**: Targets a specific `projectId` and `baseVersion` with a `source` and explicit `StateChange[]` operations. A proposal is reviewable and never an applied state update until validated and applied by the engine.

## 4. API Shapes

- `POST /api/analyse`:
  - Request: `{ text: string }`
  - Success: `{ success: true, data: { project: ProjectState, warnings: string[] } }`
- `POST /api/reply`:
  - Request: `{ project: ProjectState, reply: string }`
  - Success: `{ success: true, data: { proposal: ChangeProposal, warnings: string[] } }`
- Error (both endpoints):
  - `{ success: false, error: { code: ApiErrorCode, message: string, retryable: boolean } }`
  - Codes: `INVALID_INPUT`, `INPUT_TOO_LONG`, `NOT_PROJECT_REQUEST`, `RATE_LIMITED`, `PROVIDER_ERROR`, `INVALID_AI_OUTPUT`, `TIMEOUT`, `INTERNAL_ERROR`.

## 5. Engine Interface Signatures (`DeterministicEngine`)

- `verifyEvidence(source, quotes) -> EngineResult<VerifiedEvidenceResult>`
- `validateExtraction(source, draft) -> EngineResult<{ draft, reviewFlags }>`
- `detectGaps(project) -> DetectedGap[]`
- `createProjectState(input) -> EngineResult<ProjectState>`
- `validateProjectState(project) -> EngineResult<ProjectState>`
- `buildProposalFromReply(input) -> EngineResult<ChangeProposal>`
- `validateProposal(input) -> EngineResult<ChangeProposal>`
- `applyProposal(input) -> EngineResult<ProjectState>`
- `resolveDecision(input) -> EngineResult<ProjectState>`
- `propagateDependencies(project) -> EngineResult<ProjectState>`
- `prioritizeDecisions(decisions) -> Decision[]`
- `compileArtifacts(project) -> EngineResult<ProjectArtifacts>`
- `updateItemManually(input) -> EngineResult<ProjectState>`
- `updateRecommendationStatus(input) -> EngineResult<ProjectState>`

## 6. Fixture Usage

Synthetic fixtures live in `tests/fixtures/restaurant.ts` (exported via `tests/fixtures/index.ts`) and provide consistent, schema-valid samples for independent AI, engine, and frontend development. They are synthetic only and not connected to production behavior.

## 7. Approved Additive Extensions (`schemaVersion: 1`)

- **`Decision.pendingChange?: PendingChange`**: Non-recursive, optional deferred item change (`revise` or `supersede`) created when an uncertain or conditional client reply targets an existing item. Tracks `id`, `targetItemId`, `acceptOptionId`, `operation` (with `previous` precondition snapshot), `proposalEvidence`, optional `confirmationEvidence`, and `status` (`pending | applied | rejected | invalidated`).
  - **Engine semantics**: Selecting `acceptOptionId` without valid `answer.evidence` is rejected (`EVIDENCE_NOT_FOUND`). When confirmed with valid evidence and matching `previous` snapshot, `resolveDecision` applies the change atomically in the same revision. Intervening edits mark `pendingChange.status = "invalidated"` and raise an open `ReviewFlag`. Reopening a resolved decision never reverses an already-applied change.
- **`Item.deactivationOrigin?: "manual" | "dependency"` & `Decision.deactivationOrigin?: "manual" | "dependency"`**: Optional ownership marker distinguishing manual pauses from dependency-driven deactivation.
  - **Engine semantics**: `propagateDependencies` records `"dependency"` when deactivating, clears the field when reactivating, and **never** reactivates a record marked `"manual"` even when referenced by an `activate` rule. Legacy inactive/deactivated records without the field are handled conservatively.
- **Compatibility**: Both fields are optional and backward-compatible with `schemaVersion: 1`. Existing fixtures, stored JSON, AI schemas, and API routes continue to parse unchanged. Frontend developers should attach verified client evidence before confirming a `pendingChange` acceptance option.

## 8. Contract Change Procedure

Shared contract changes require agreement from affected developers in the team's WhatsApp group before implementation.
