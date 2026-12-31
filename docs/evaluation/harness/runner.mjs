// BriefReady E6 — Eval A + B Execution Runner (Local Infrastructure)
// Supports both comparison arms, mechanical proposal application, multi-turn
// state management, request pacing, bounded retries, hard 60-call budget
// (in-process OR shared cross-process via file), raw response & state retention,
// failure classification, telemetry, and anonymous blind-scoring packet generation.
//
// Zero external requests when invoked with synthetic adapters/fetch.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { adaptArmAForBlindRender, adaptArmBForBlindRender } from "./blind-render.mjs";

export const HARD_CALL_BUDGET = 60;
export const DEFAULT_PACING_MS = 15_000;
export const DEFAULT_TIMEOUT_MS = 25_000;
export const DEFAULT_MAX_RETRIES = 1;

export const FAILURE_CLASSES = Object.freeze([
  "PROVIDER_ERROR",
  "TIMEOUT",
  "FORMAT_ERROR",
  "VALIDATION_ERROR",
  "BLOCKED_BY_PRIOR_TURN",
]);

/** Minimal structural validator matching baseline_prompt.v3.md schema. */
export function validateBaselineOutput(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "Output must be a JSON object" };
  }
  const requiredArrays = [
    "confirmedItems",
    "tentativeItems",
    "exclusions",
    "supersededItems",
    "openQuestions",
    "resolvedQuestions",
    "recommendations",
  ];
  if (typeof value.projectTitle !== "string" || !value.projectTitle.trim()) {
    return { ok: false, error: "projectTitle must be a non-empty string" };
  }
  if (typeof value.brief !== "string") {
    return { ok: false, error: "brief must be a string" };
  }
  for (const key of requiredArrays) {
    if (!Array.isArray(value[key])) {
      return { ok: false, error: `${key} must be an array` };
    }
  }
  return { ok: true, value };
}

/** Deterministic seeded shuffle for anonymous scoring packet ordering. */
function seededShuffle(items, seed = "e6.1d-v3") {
  const arr = [...items];
  const hash = crypto.createHash("sha256").update(seed).digest();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = hash[i % hash.length] % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Shared provider-call budget & pacing controller.
 * Enforces the hard 60-call outbound cap across BOTH arms and ALL retries.
 * When `budgetFile` is provided, counts actual outbound reservations recorded
 * across separate processes (including server-side retries inside capture-preload.mjs).
 */
export class CallBudgetController {
  constructor({
    hardCap = HARD_CALL_BUDGET,
    pacingMs = DEFAULT_PACING_MS,
    budgetFile = "",
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = () => Date.now(),
  } = {}) {
    this.hardCap = hardCap;
    this.pacingMs = pacingMs;
    this.budgetFile = budgetFile;
    this.sleep = sleep;
    this.now = now;
    this.callsIssued = 0;
    this.lastCallAt = null;
    this.waits = [];
  }

  _readFileCount() {
    if (!this.budgetFile || !fs.existsSync(this.budgetFile)) return 0;
    const content = fs.readFileSync(this.budgetFile, "utf8").trim();
    return content ? content.split("\n").length : 0;
  }

  async acquire(retryAfterMs = 0, { reserveLocalSlot = true } = {}) {
    const used = this.budgetFile ? this._readFileCount() : this.callsIssued;
    if (used >= this.hardCap) {
      const err = new Error(`Hard provider call budget exceeded (${this.hardCap})`);
      err.code = "BUDGET_EXCEEDED";
      throw err;
    }
    const elapsed = this.lastCallAt === null ? Infinity : this.now() - this.lastCallAt;
    const pacingWait = elapsed < this.pacingMs ? this.pacingMs - elapsed : 0;
    const waitMs = Math.max(pacingWait, retryAfterMs);
    if (waitMs > 0) {
      this.waits.push(waitMs);
      await this.sleep(waitMs);
    }
    // Re-check after sleeping in case another process consumed the remaining slot.
    const usedAfterWait = this.budgetFile ? this._readFileCount() : this.callsIssued;
    if (usedAfterWait >= this.hardCap) {
      const err = new Error(`Hard provider call budget exceeded (${this.hardCap})`);
      err.code = "BUDGET_EXCEEDED";
      throw err;
    }
    if (reserveLocalSlot) {
      this.callsIssued += 1;
    }
    this.lastCallAt = this.now();
    return this.budgetFile ? usedAfterWait + 1 : this.callsIssued;
  }

  snapshot() {
    const used = this.budgetFile ? this._readFileCount() : this.callsIssued;
    return {
      hardCap: this.hardCap,
      callsIssued: used,
      remaining: Math.max(0, this.hardCap - used),
      pacingMs: this.pacingMs,
      totalWaitedMs: this.waits.reduce((a, b) => a + b, 0),
      budgetFile: this.budgetFile || null,
    };
  }
}

function parseRetryAfterMs(headers) {
  const raw = headers?.get?.("retry-after") ?? headers?.["retry-after"] ?? null;
  if (!raw) return 0;
  const secs = Number(raw);
  return Number.isFinite(secs) && secs > 0 ? Math.ceil(secs * 1000) : 0;
}

function classifyFetchError(error) {
  if (error?.name === "TimeoutError" || error?.name === "AbortError") {
    return "TIMEOUT";
  }
  return "PROVIDER_ERROR";
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function appendJsonl(filePath, record) {
  fs.appendFileSync(filePath, JSON.stringify(record) + "\n");
}

function extractProject(body) {
  return body?.data?.project ?? body?.project ?? null;
}

function extractProposal(body) {
  return body?.data?.proposal ?? body?.proposal ?? null;
}

/**
 * Execute one benchmark run across Arm A and Arm B.
 *
 * Dependencies are injected so offline tests use synthetic functions with zero
 * network calls, while live runs bind real Groq / local endpoint callers via
 * `live-bindings.mjs`.
 */
export async function runBenchmark({
  corpus,
  outDir,
  includeDrafts = false,
  budget = new CallBudgetController(),
  maxRetries = DEFAULT_MAX_RETRIES,
  maxRetriesArmA = maxRetries,
  // Real /api/analyse and /api/reply already perform up to 1 internal retry inside
  // src/lib/ai/groq.ts; pass maxRetriesArmB: 0 when bound to those endpoints.
  maxRetriesArmB = maxRetries,
  armACall,
  armBAnalyse,
  armBReply,
  applyProposal,
  compileBrief = () => "",
  shuffleSeed = "e6.1d-v3",
}) {
  if (!armACall || !armBAnalyse || !armBReply || !applyProposal) {
    throw new Error("runBenchmark requires armACall, armBAnalyse, armBReply, and applyProposal handlers.");
  }

  ensureDir(outDir);
  const statesDir = path.join(outDir, "states");
  ensureDir(statesDir);
  const rawLogPath = path.join(outDir, "raw_responses.jsonl");
  const eventsLogPath = path.join(outDir, "events.jsonl");

  const cases = (corpus.cases || []).filter((c) => includeDrafts || c.status === "frozen");
  const skippedDrafts = (corpus.cases || [])
    .filter((c) => !includeDrafts && c.status !== "frozen")
    .map((c) => c.id);

  const telemetry = {
    startedAt: new Date().toISOString(),
    completedAt: null,
    casesSelected: cases.length,
    casesSkippedDraft: skippedDrafts,
    turnsScheduledPerArm: cases.reduce((s, c) => s + (c.turns?.length || 0), 0),
    arms: {
      A: { turnsAttempted: 0, turnsCompleted: 0, retries: 0, totalLatencyMs: 0, promptTokens: 0, completionTokens: 0, failures: {} },
      B: { turnsAttempted: 0, turnsCompleted: 0, retries: 0, totalLatencyMs: 0, promptTokens: 0, completionTokens: 0, failures: {} },
    },
    budget: null,
  };

  const recordFailure = (arm, failureClass) => {
    telemetry.arms[arm].failures[failureClass] = (telemetry.arms[arm].failures[failureClass] || 0) + 1;
  };

  const blindEntries = [];
  const caseResults = [];

  for (const testCase of cases) {
    const turns = testCase.turns || [];
    const caseSummary = { caseId: testCase.id, split: testCase.split || testCase.classification || "unknown", armA: [], armB: [] };

    // --- Arm A (multi-turn full client history + prior JSON verbatim) ---
    const armAPriorMessages = [];
    let armAPriorOutput = null;
    let armABlocked = false;

    for (let tIdx = 0; tIdx < turns.length; tIdx++) {
      const turn = turns[tIdx];
      const turnText = typeof turn === "string" ? turn : turn.text;
      const turnNumber = tIdx + 1;
      telemetry.arms.A.turnsAttempted += 1;

      if (armABlocked) {
        recordFailure("A", "BLOCKED_BY_PRIOR_TURN");
        caseSummary.armA.push({ turn: turnNumber, ok: false, failureClass: "BLOCKED_BY_PRIOR_TURN" });
        appendJsonl(eventsLogPath, { arm: "A", caseId: testCase.id, turn: turnNumber, ok: false, failureClass: "BLOCKED_BY_PRIOR_TURN" });
        continue;
      }

      let succeeded = false;
      let lastFailure = null;
      let retryAfterMs = 0;

      for (let attempt = 0; attempt <= maxRetriesArmA; attempt++) {
        if (attempt > 0) telemetry.arms.A.retries += 1;
        let callNumber;
        try {
          callNumber = await budget.acquire(retryAfterMs, { reserveLocalSlot: !budget.budgetFile });
          retryAfterMs = 0;
        } catch (err) {
          lastFailure = "PROVIDER_ERROR";
          appendJsonl(eventsLogPath, { arm: "A", caseId: testCase.id, turn: turnNumber, attempt, ok: false, failureClass: lastFailure, reason: err.message });
          break;
        }

        const startedAt = Date.now();
        let res;
        try {
          res = await armACall({
            caseId: testCase.id,
            turn: turnNumber,
            message: turnText,
            priorMessages: [...armAPriorMessages],
            priorOutput: armAPriorOutput,
            attempt,
            callNumber,
          });
        } catch (err) {
          const latencyMs = Date.now() - startedAt;
          telemetry.arms.A.totalLatencyMs += latencyMs;
          lastFailure = classifyFetchError(err);
          appendJsonl(rawLogPath, { arm: "A", caseId: testCase.id, turn: turnNumber, attempt, callNumber, status: null, latencyMs, error: err?.name || "Error" });
          break;
        }

        const latencyMs = Date.now() - startedAt;
        telemetry.arms.A.totalLatencyMs += latencyMs;
        if (res.usage) {
          telemetry.arms.A.promptTokens += res.usage.prompt_tokens || 0;
          telemetry.arms.A.completionTokens += res.usage.completion_tokens || 0;
        }
        appendJsonl(rawLogPath, {
          arm: "A",
          caseId: testCase.id,
          turn: turnNumber,
          attempt,
          callNumber,
          status: res.status,
          latencyMs,
          usage: res.usage || null,
          rawText: res.rawText ?? null,
        });

        if (res.status === 429) {
          retryAfterMs = parseRetryAfterMs(res.headers);
          lastFailure = "PROVIDER_ERROR";
          continue;
        }
        if (res.status === 400) {
          lastFailure = "FORMAT_ERROR";
          continue;
        }
        if (!res.ok) {
          lastFailure = "PROVIDER_ERROR";
          break;
        }

        let parsed;
        try {
          parsed = typeof res.rawText === "string" ? JSON.parse(res.rawText) : res.body;
        } catch {
          lastFailure = "FORMAT_ERROR";
          continue;
        }

        const check = validateBaselineOutput(parsed);
        if (!check.ok) {
          lastFailure = "VALIDATION_ERROR";
          continue;
        }

        armAPriorMessages.push(turnText);
        armAPriorOutput = check.value;
        fs.writeFileSync(path.join(statesDir, `${testCase.id}_armA_t${turnNumber}.json`), JSON.stringify(check.value, null, 2));
        telemetry.arms.A.turnsCompleted += 1;
        caseSummary.armA.push({ turn: turnNumber, ok: true, callNumber, attempt, latencyMs });
        appendJsonl(eventsLogPath, { arm: "A", caseId: testCase.id, turn: turnNumber, attempt, callNumber, ok: true });
        succeeded = true;
        break;
      }

      if (!succeeded) {
        armABlocked = true;
        recordFailure("A", lastFailure || "PROVIDER_ERROR");
        caseSummary.armA.push({ turn: turnNumber, ok: false, failureClass: lastFailure || "PROVIDER_ERROR" });
        appendJsonl(eventsLogPath, { arm: "A", caseId: testCase.id, turn: turnNumber, ok: false, failureClass: lastFailure || "PROVIDER_ERROR" });
      }
    }

    // --- Arm B (integrated endpoints + mechanical applyProposal) ---
    let armBState = null;
    let armBBlocked = false;

    for (let tIdx = 0; tIdx < turns.length; tIdx++) {
      const turn = turns[tIdx];
      const turnText = typeof turn === "string" ? turn : turn.text;
      const turnNumber = tIdx + 1;
      telemetry.arms.B.turnsAttempted += 1;

      if (armBBlocked) {
        recordFailure("B", "BLOCKED_BY_PRIOR_TURN");
        caseSummary.armB.push({ turn: turnNumber, ok: false, failureClass: "BLOCKED_BY_PRIOR_TURN" });
        appendJsonl(eventsLogPath, { arm: "B", caseId: testCase.id, turn: turnNumber, ok: false, failureClass: "BLOCKED_BY_PRIOR_TURN" });
        continue;
      }

      let succeeded = false;
      let lastFailure = null;
      let retryAfterMs = 0;

      for (let attempt = 0; attempt <= maxRetriesArmB; attempt++) {
        if (attempt > 0) telemetry.arms.B.retries += 1;
        let callNumber;
        try {
          callNumber = await budget.acquire(retryAfterMs, { reserveLocalSlot: !budget.budgetFile });
          retryAfterMs = 0;
        } catch (err) {
          lastFailure = "PROVIDER_ERROR";
          appendJsonl(eventsLogPath, { arm: "B", caseId: testCase.id, turn: turnNumber, attempt, ok: false, failureClass: lastFailure, reason: err.message });
          break;
        }

        const startedAt = Date.now();
        let res;
        try {
          res =
            turnNumber === 1
              ? await armBAnalyse({ caseId: testCase.id, turn: turnNumber, text: turnText, attempt, callNumber })
              : await armBReply({ caseId: testCase.id, turn: turnNumber, project: armBState, reply: turnText, attempt, callNumber });
        } catch (err) {
          const latencyMs = Date.now() - startedAt;
          telemetry.arms.B.totalLatencyMs += latencyMs;
          lastFailure = classifyFetchError(err);
          appendJsonl(rawLogPath, { arm: "B", caseId: testCase.id, turn: turnNumber, attempt, callNumber, status: null, latencyMs, error: err?.name || "Error" });
          break;
        }

        const latencyMs = Date.now() - startedAt;
        telemetry.arms.B.totalLatencyMs += latencyMs;
        if (res.usage) {
          telemetry.arms.B.promptTokens += res.usage.prompt_tokens || 0;
          telemetry.arms.B.completionTokens += res.usage.completion_tokens || 0;
        }
        appendJsonl(rawLogPath, {
          arm: "B",
          caseId: testCase.id,
          turn: turnNumber,
          attempt,
          callNumber,
          status: res.status,
          latencyMs,
          usage: res.usage || null,
          rawResponse: res.body ?? null,
        });

        if (res.status === 429) {
          retryAfterMs = parseRetryAfterMs(res.headers);
          lastFailure = "PROVIDER_ERROR";
          continue;
        }
        if (res.status === 400) {
          lastFailure = "FORMAT_ERROR";
          continue;
        }
        if (!res.ok) {
          lastFailure = "PROVIDER_ERROR";
          break;
        }

        try {
          if (turnNumber === 1) {
            const project = extractProject(res.body);
            if (!project) throw new Error("Missing project in analyse response");
            armBState = project;
          } else {
            const proposal = extractProposal(res.body);
            if (!proposal) throw new Error("Missing proposal in reply response");
            // Mechanical application without manual edits or manufactured evidence.
            const applied = await applyProposal(armBState, proposal);
            if (!applied?.ok || !applied.project) {
              throw new Error(applied?.error || "Mechanical applyProposal failed");
            }
            armBState = applied.project;
          }
        } catch (err) {
          lastFailure = "VALIDATION_ERROR";
          appendJsonl(eventsLogPath, { arm: "B", caseId: testCase.id, turn: turnNumber, attempt, callNumber, ok: false, failureClass: lastFailure, reason: err.message });
          break;
        }

        fs.writeFileSync(path.join(statesDir, `${testCase.id}_armB_t${turnNumber}.json`), JSON.stringify(armBState, null, 2));
        telemetry.arms.B.turnsCompleted += 1;
        caseSummary.armB.push({ turn: turnNumber, ok: true, callNumber, attempt, latencyMs });
        appendJsonl(eventsLogPath, { arm: "B", caseId: testCase.id, turn: turnNumber, attempt, callNumber, ok: true });
        succeeded = true;
        break;
      }

      if (!succeeded) {
        armBBlocked = true;
        recordFailure("B", lastFailure || "PROVIDER_ERROR");
        caseSummary.armB.push({ turn: turnNumber, ok: false, failureClass: lastFailure || "PROVIDER_ERROR" });
        appendJsonl(eventsLogPath, { arm: "B", caseId: testCase.id, turn: turnNumber, ok: false, failureClass: lastFailure || "PROVIDER_ERROR" });
      }
    }

    // Generate blind-rendered entries for final completed outputs.
    if (armAPriorOutput) {
      const rendered = adaptArmAForBlindRender(armAPriorOutput);
      blindEntries.push({ caseId: testCase.id, arm: "A", sampleId: rendered.sampleId, markdown: rendered.markdown });
    }
    if (armBState) {
      const rendered = adaptArmBForBlindRender(armBState, compileBrief(armBState));
      blindEntries.push({ caseId: testCase.id, arm: "B", sampleId: rendered.sampleId, markdown: rendered.markdown });
    }

    caseResults.push(caseSummary);
  }

  telemetry.completedAt = new Date().toISOString();
  telemetry.budget = budget.snapshot();

  const shuffled = seededShuffle(blindEntries, shuffleSeed);
  const scoringPacketMd = [
    "# BriefReady E6 — Anonymous Scoring Packet",
    `Generated: ${telemetry.completedAt} | Samples: ${shuffled.length}`,
    ...shuffled.map((e) => e.markdown),
  ].join("\n\n---\n\n");

  const unblindingKey = shuffled.map(({ sampleId, caseId, arm }) => ({ sampleId, caseId, arm }));

  fs.writeFileSync(path.join(outDir, "scoring_packet.md"), scoringPacketMd);
  fs.writeFileSync(path.join(outDir, "unblinding_key.json"), JSON.stringify(unblindingKey, null, 2));
  fs.writeFileSync(path.join(outDir, "telemetry.json"), JSON.stringify(telemetry, null, 2));
  fs.writeFileSync(path.join(outDir, "case_results.json"), JSON.stringify(caseResults, null, 2));

  return { telemetry, caseResults, blindCount: shuffled.length };
}
