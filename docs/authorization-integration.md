# BriefReady — Explicit Authorization Integration Handoff (E12.1–E12.1E)

Complete standalone reference for integrating the explicit authorization architecture on `integration/authorization`. All signatures, schemas, error codes, and behaviors match the current engine implementation (`36/36` test files, `218/218` tests passing, `typecheck`/`lint`/`build` green).

---

## 1. Architecture Changes

### 1.1 What Was Wrong Previously
Independent adversarial review and probe execution (E11.3) reproduced four core gaps:
1. **Unverified authorization binding**: An affirmative reply (`"Yes, the logo looks great."`) could authorize an unrelated pending budget revision, and a single shared span (`"Yes, approve both changes."`) could auto-apply multiple pending decisions silently.
2. **Unlinked prose clearing conditional scope**: Topic-relevant declarative prose (`"Online ordering is popular with our competitors."`) or unrelated linked decisions could unmask conditional scope into agreed deliverables.
3. **Chronology ambiguity**: Equal wall-clock timestamps (`T1 === T1`) or reordered `project.sources[]` arrays could flip authorization between allowed and rejected.
4. **Conflated review gates & advisory warnings**: Ordinary `reviewStatus: "reviewed"` resolved all open flags on an item, including authorization holds and conditional-scope restrictions.

Additional hardening landed in E12.1:
- **P4**: Whole-token Unicode boundaries (`[\p{L}\p{N}\p{M}]`) at all quote lengths, numeric continuity guards (`25,000` / `12.50`), and hyphenated polarity-prefix guards (`non-refundable`).
- **P11A**: Manual changes to `commitment` or `specStatus` now switch provenance to `"builder-edited"` (previously only `title`/`description` did).

### 1.2 Before / After State Lifecycle
- **Before**: `buildProposalFromReply` → `applyProposal` (or `resolveDecision`) could auto-apply a `pendingChange` acceptance whenever lexical checks passed, with no explicit proof that a human verified the quote against the exact operation.
- **After**:
  1. `buildProposalFromReply` produces a reviewable `ChangeProposal`. Any `pendingChange` acceptance carries `authorizationBinding.mode = "ai-proposal"` and an `authorization-hold` `ReviewFlag` (never `"builder-verified"`).
  2. Calling `applyProposal`, `resolveDecision`, or `applyAuthorizedBatch` on an unverified `pendingChange` acceptance **fails closed** (`INVALID_TRANSITION`).
  3. The builder explicitly verifies the exact client quote beside the proposed operation diff via `authorizeProposalPendingChanges`, `buildBuilderAuthorizationBinding`, or `applyAuthorizedBatch`.
  4. The engine validates `decisionId`, `pendingChangeId`, canonical `operationFingerprint`, `baseVersion`, exact evidence spans, and canonical `Source.sequence` chronology, then commits atomically inside `commitTransaction`.
  5. Existing agreed scope remains untouched in `checklist` while a tentative revision or withdrawal decision is still pending.

### 1.3 Shared Contract Changes (`src/lib/contracts/`)
All extensions are additive and optional on `schemaVersion: 1`:

| Schema | Added Field(s) | Purpose |
|---|---|---|
| `SourceSchema` | `sequence?: number` | Strictly increasing engine-assigned ingest sequence (`1, 2, ...`). Immune to equal timestamps and array reordering. |
| `AuthorizationModeSchema` | `"ai-proposal" \| "builder-verified" \| "manual-override"` | Distinguishes untrusted AI candidates, explicit human verification, and manual overrides without client consent. |
| `AuthorizationBindingSchema` | `decisionId`, `pendingChangeId`, `operationFingerprint`, `baseVersion`, `mode`, `evidence`, `verifiedAt`, `revisionId?` | Optional on `DecisionAnswer.authorizationBinding` and `PendingChange.authorization`. Prevents cross-decision transfer and stale operation reuse. |
| `ReviewFlagKindSchema` | `"advisory" \| "authorization-hold" \| "conditional-scope" \| "conflict"` | Optional `kind`, `decisionId`, `resolutionEvidence` on `ReviewFlagSchema`. Separates dismissible advisories from enforceable gates. |
| `ScopeClearanceSchema` | `id`, `itemId`, `itemTitle`, `itemFingerprint?`, `clearsUpToSequence`, `mode`, `decisionId?`, `evidence`, `verifiedAt` | Optional `clearances?: ScopeClearance[]` on `ItemSchema`. Bound to full item semantics (`id`, `title`, `description`, `commitment`, `specStatus`). |

### 1.4 Source Sequencing, Legacy Migration & Limitations
- Assigned automatically in `createProjectState` (`sequence: 1`) and `buildProposalFromReply` (`nextSourceSequence`). Duplicate or caller-manipulated sequences are rejected.
- Legacy unsequenced or partially sequenced projects are normalized deterministically via `ensureSourceSequences` **before** authorization checks and automatically inside `commitTransaction`.
- Pure `loadProject` / `importProjectFromJson` preserve stored JSON verbatim for round-trip equality and `saveProject` idempotency. Call `migrateLegacySourceSequences(project)` from `@/lib/storage` only if eager normalization outside a transaction is needed.
- **Limitation**: Unsigned external JSON files remain unauthenticated external handoffs. `Source.sequence` guarantees internal structural ordering, not cryptographic tamper resistance.
- **Backward compatibility**: All existing `schemaVersion: 1` projects, fixtures, `ExtractionDraft`, and `ReplyDraft` schemas parse unchanged.

---

## 2. Individual Responsibilities

- **Aditya (`src/lib/engine/`, `src/lib/storage/`, `src/lib/contracts/`)**:
  - Maintain authorization invariants, canonical sequencing, persistent review gates, `ScopeClearance`, and contract documentation.
  - Remaining post-integration engine waves: **E12.2** (P1 deferral/build-exclusion gating, P2/P13 generalized conflict clusters, P9/P14 warnings, P10 revision-history ancestry) and **E12.3** (P6 withdrawal polarity, P7 qualified acceptance, P8A contrastive clause split, P12 Hinglish/idiomatic approvals).
- **Ashutosh (`src/lib/ai/`, `src/app/api/`, `tests/ai/`, `tests/api/`)**:
  - Maintain AI/API compatibility with explicit authorization; keep `ExtractionDraft` and `ReplyDraft` unchanged.
  - Never construct or emit `AuthorizationBinding` with `mode: "builder-verified"`.
  - Verify held confirmations, reply proposals, and warning propagation end-to-end without duplicating engine logic.
  - `tests/ai/pendingChange.test.ts` is already updated to call `authorizeProposalPendingChanges` before `applyProposal`.
- **Khyati (`src/features/workspace/`, `src/app/`, `tests/frontend/`) & Sukrit (`src/components/ui/`, `src/styles/`)**:
  - Integrate explicit authorization into the existing selective proposal approval flow.
  - Display exact client quotations beside the proposed operation diff (`previous -> next` or withdrawal target).
  - Support single-decision confirmation (`buildBuilderAuthorizationBinding` → `resolveDecision`) and atomic multi-decision batch approval (`applyAuthorizedBatch`) with per-decision checkboxes.
  - Render open `ReviewFlag` entries where `kind` is `"authorization-hold" | "conditional-scope" | "conflict"` distinctly from dismissible warnings.
  - Provide governed conditional-scope recovery (`clearConditionalScope`) for held items.
  - Preserve existing agreed scope while tentative revisions remain pending.
  - Coordinate frontend edits between Khyati and Sukrit before modifying overlapping components.

---

## 3. Exact Exported Signatures & Examples

### 3.1 `authorizeProposalPendingChanges` (`@/lib/engine`)
Upgrades selected `pendingChange` resolutions inside a `ChangeProposal` from `"ai-proposal"` to `"builder-verified"`. **Returns a new `ChangeProposal` — does NOT apply it.** Pass `authRes.value` to `applyProposal`.

```ts
export function authorizeProposalPendingChanges(input: {
  project: ProjectState;
  proposal: ChangeProposal;
  decisionIds: readonly string[];
  verifiedAt: string;
}): EngineResult<ChangeProposal>
```

```ts
const authRes = authorizeProposalPendingChanges({
  project,
  proposal,
  decisionIds: selectedPendingDecisionIds,
  verifiedAt: new Date().toISOString(),
});
if (!authRes.ok) return showError(authRes.error.message);

const appliedRes = applyProposal({
  project,
  proposal: authRes.value,
  now: new Date().toISOString(),
  revisionId: crypto.randomUUID(),
});
```

### 3.2 `buildBuilderAuthorizationBinding` (`@/lib/engine`)
Constructs a validated `AuthorizationBinding` (`mode: "builder-verified"`) for a single decision without mutating `project`.

```ts
export function buildBuilderAuthorizationBinding(input: {
  project: ProjectState;
  decisionId: string;
  evidence: Evidence[];
  verifiedAt: string;
  revisionId?: string;
}): EngineResult<AuthorizationBinding>
```

```ts
const now = new Date().toISOString();
const revisionId = crypto.randomUUID();
const bindingRes = buildBuilderAuthorizationBinding({
  project,
  decisionId: decision.id,
  evidence: verifiedEvidence,
  verifiedAt: now,
  revisionId,
});
if (!bindingRes.ok) return showError(bindingRes.error.message);

const nextRes = resolveDecision({
  project,
  decisionId: decision.id,
  answer: {
    optionId: decision.pendingChange!.acceptOptionId,
    text: answerText,
    evidence: verifiedEvidence,
    authorizationBinding: bindingRes.value,
  },
  now,
  revisionId,
});
```

### 3.3 `applyAuthorizedBatch` (`@/lib/engine`)
Atomically authorizes and applies multiple explicitly verified pending-change decisions in **one transaction** (version increments once; all-or-nothing rollback on any error).

```ts
export interface AuthorizedBatchApproval {
  decisionId: string;
  optionId: string;
  text: string;
  evidence: Evidence[];
  authorizationBinding: AuthorizationBinding;
}

export function applyAuthorizedBatch(input: {
  project: ProjectState;
  approvals: AuthorizedBatchApproval[];
  now: string;
  revisionId: string;
}): EngineResult<ProjectState>
```

### 3.4 `clearConditionalScope` (`@/lib/engine`)
Clears conditional/uncertain scope on an active item using strictly newer (`seq > restrictedSeq`), adequate, non-interrogative, clean client evidence. Binds `ScopeClearance` to full item semantics (`itemFingerprint`).

```ts
export function clearConditionalScope(input: {
  project: ProjectState;
  itemId: string;
  evidence: Evidence[];
  decisionId?: string;
  now: string;
  revisionId: string;
}): EngineResult<ProjectState>
```

### 3.5 Expected Error Handling
| Code | Typical Cause | UI Action |
|---|---|---|
| `INVALID_TRANSITION` | Missing/unverified `ai-proposal` binding, stale `operationFingerprint`, shared span without explicit binding, `manual-override` on client-quoted change, interrogative/uncertain clearance | Keep pending; display exact message and require explicit verification or newer client quote. |
| `EVIDENCE_NOT_FOUND` | Reused original tentative proposal evidence, empty/non-verbatim evidence, or inadequate quote | Keep pending; prompt builder to select a valid confirmation span. |
| `STALE_VERSION` | Reusing an authorized proposal after `project.version` advanced | Refresh proposal against latest project state. |
| `DUPLICATE_ID` | Duplicate `decisionId` in batch or duplicate `Source.sequence` | Reject and report invariant error. |
| `INVALID_SCHEMA` | Caller-manipulated `Source.sequence` on initial/reply source | Strip caller `sequence` or let engine assign it. |

---

## 4. Integration Acceptance Criteria & Browser Scenarios

1. **Single pending revision**: Confirmed budget `INR 20,000` → tentative `INR 25,000` → reply `"Yes, make it INR 25,000."`
   - Before approval: budget stays `INR 20,000` in agreed checklist; proposal shows held revision beside client quote.
   - After explicit approval: updates once to `INR 25,000` with both evidence spans preserved.
2. **Unrelated affirmative reply**: Pending budget revision → reply `"Yes, the logo looks great."`
   - Does **not** auto-apply; displays quote beside budget diff so builder catches the mismatch.
3. **Batch approval**: Two pending changes → reply `"Yes, approve both changes."`
   - Per-decision checkboxes allow selecting one or both; approving both increments `version` once atomically.
4. **Conditional scope recovery**: Conditional item `"Online ordering"` → unrelated prose stays held; governed `"Confirm with client reply"` (`clearConditionalScope`) unlocks it, and editing its `description` invalidates the clearance.
5. **Persistent gate protection**: Dismissing warnings or marking item `reviewed` does **not** clear open `"authorization-hold"` or `"conditional-scope"` gates.

---

## 5. Git Integration Workflow

Follow the standard team workflow in `docs/rules.md`:

1. Develop on your individual branch (`ashu`, `khyati/frontend`, etc.); never develop directly on `main`.
2. Sync with `origin/main` before starting and before opening a PR (`git fetch origin && git merge origin/main`).
3. Coordinate overlapping file edits with the module owner before modifying shared files.
4. Open PRs targeting **`main`**, preserving individual commit authorship.
5. Merge only after coordinated team review and a passing full check (`npm test`, `npm run typecheck`, `npm run lint`, `npm run build`).
