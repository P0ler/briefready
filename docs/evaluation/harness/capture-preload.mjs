// Benchmark-only Node.js fetch instrumentation (--import ./capture-preload.mjs).
// Captures raw provider completion responses without modifying production code,
// altering app behavior, exposing credentials, or logging Authorization headers.
// Optionally enforces a shared cross-process hard provider-call budget via
// BENCHMARK_BUDGET_FILE + BENCHMARK_BUDGET_CAP before issuing any outbound fetch.
import crypto from "node:crypto";
import fs from "node:fs";

const LOG_PATH = process.env.BENCHMARK_CAPTURE_LOG || "/tmp/e6_raw_capture.jsonl";
const BUDGET_FILE = process.env.BENCHMARK_BUDGET_FILE || "";
const BUDGET_CAP = Number(process.env.BENCHMARK_BUDGET_CAP || "60");
const CAPTURE_SOURCE = process.env.BENCHMARK_CAPTURE_SOURCE || "server";
const TARGET_HOSTS = (process.env.BENCHMARK_CAPTURE_HOSTS || "api.groq.com")
  .split(",")
  .map((h) => h.trim())
  .filter(Boolean);

const originalFetch = globalThis.fetch;
let seq = 0;
const signatureCounts = new Map();

function sanitizeUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return rawUrl.split("?")[0];
  }
}

function isTargetUrl(rawUrl) {
  try {
    const host = new URL(rawUrl).host;
    return TARGET_HOSTS.some((target) => host === target || host.endsWith(`.${target}`));
  } catch {
    return TARGET_HOSTS.some((target) => rawUrl.includes(target));
  }
}

function extractRequestMeta(body) {
  if (typeof body !== "string") {
    return { model: null, schemaName: null, responseFormatType: null, callSignature: null };
  }
  try {
    const parsed = JSON.parse(body);
    const model = parsed.model ?? null;
    const responseFormatType = parsed.response_format?.type ?? null;
    const schemaName = parsed.response_format?.json_schema?.name ?? null;
    const sigPayload = JSON.stringify({
      model,
      schemaName,
      responseFormatType,
      messages: parsed.messages ?? null,
    });
    const callSignature = crypto.createHash("sha256").update(sigPayload).digest("hex").slice(0, 16);
    return { model, schemaName, responseFormatType, callSignature };
  } catch {
    return { model: null, schemaName: null, responseFormatType: null, callSignature: null };
  }
}

function nextRetryAttempt(callSignature) {
  if (!callSignature) return 0;
  const prev = signatureCounts.get(callSignature) ?? 0;
  signatureCounts.set(callSignature, prev + 1);
  return prev;
}

function sleepSync(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // Brief spin for cross-process lock contention (<5ms typical).
  }
}

/**
 * Atomic file-backed cross-process budget reservation.
 * Throws BEFORE calling originalFetch when count >= BUDGET_CAP.
 */
function reserveSharedBudgetSlot(meta) {
  if (!BUDGET_FILE) return null;
  const lockPath = `${BUDGET_FILE}.lock`;
  let fd = null;
  for (let attempt = 0; attempt < 200; attempt++) {
    try {
      fd = fs.openSync(lockPath, "wx");
      break;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      sleepSync(5);
    }
  }
  if (fd === null) {
    const err = new Error("Could not acquire shared benchmark budget lock");
    err.code = "BUDGET_LOCK_TIMEOUT";
    throw err;
  }

  try {
    const existing = fs.existsSync(BUDGET_FILE) ? fs.readFileSync(BUDGET_FILE, "utf8") : "";
    const count = existing.trim() ? existing.trim().split("\n").length : 0;
    if (count >= BUDGET_CAP) {
      const err = new Error(`Hard provider call budget exceeded (${BUDGET_CAP})`);
      err.code = "BUDGET_EXCEEDED";
      throw err;
    }
    const slot = count + 1;
    fs.appendFileSync(
      BUDGET_FILE,
      JSON.stringify({
        slot,
        pid: process.pid,
        source: CAPTURE_SOURCE,
        schemaName: meta.schemaName ?? null,
        callSignature: meta.callSignature ?? null,
        timestamp: new Date().toISOString(),
      }) + "\n"
    );
    return slot;
  } finally {
    fs.closeSync(fd);
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // Ignore cleanup race.
    }
  }
}

globalThis.fetch = async function instrumentedFetch(input, init) {
  const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (!isTargetUrl(rawUrl)) {
    return originalFetch(input, init);
  }

  const startedAt = Date.now();
  const timestamp = new Date(startedAt).toISOString();
  const callSeq = ++seq;
  const { model, schemaName, responseFormatType, callSignature } = extractRequestMeta(init?.body);
  const retryAttempt = nextRetryAttempt(callSignature);
  const url = sanitizeUrl(rawUrl);

  // Enforce cross-process hard cap BEFORE outbound network call.
  const budgetSlot = reserveSharedBudgetSlot({ schemaName, callSignature });

  try {
    const response = await originalFetch(input, init);
    const latencyMs = Date.now() - startedAt;
    const cloned = response.clone();
    const rawText = await cloned.text();
    let usage = null;
    let content = null;
    let finishReason = null;
    let parseError = null;
    try {
      const parsed = JSON.parse(rawText);
      usage = parsed.usage ?? null;
      content = parsed.choices?.[0]?.message?.content ?? null;
      finishReason = parsed.choices?.[0]?.finish_reason ?? null;
    } catch {
      parseError = "NON_JSON_RESPONSE";
    }

    fs.appendFileSync(
      LOG_PATH,
      JSON.stringify({
        seq: callSeq,
        budgetSlot,
        source: CAPTURE_SOURCE,
        pid: process.pid,
        timestamp,
        url,
        model,
        schemaName,
        responseFormatType,
        callSignature,
        retryAttempt,
        status: response.status,
        latencyMs,
        usage,
        finishReason,
        content,
        parseError,
        rawError: response.ok ? null : rawText.slice(0, 1000),
      }) + "\n"
    );
    return response;
  } catch (error) {
    fs.appendFileSync(
      LOG_PATH,
      JSON.stringify({
        seq: callSeq,
        budgetSlot,
        source: CAPTURE_SOURCE,
        pid: process.pid,
        timestamp,
        url,
        model,
        schemaName,
        responseFormatType,
        callSignature,
        retryAttempt,
        status: null,
        latencyMs: Date.now() - startedAt,
        usage: null,
        finishReason: null,
        content: null,
        parseError: null,
        networkError: error instanceof Error ? error.name : "UnknownError",
      }) + "\n"
    );
    throw error;
  }
};
