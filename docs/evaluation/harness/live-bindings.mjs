// Live integration bindings for BriefReady E6 runner.mjs.
// Binds:
// - Arm A: standalone Groq structured-prompting caller matching baseline_prompt.v3.md
//          and src/lib/ai/groq.ts parameters (reasoning_effort: "low", 25s timeout, no temp/max_tokens).
// - Arm B: actual local POST /api/analyse and POST /api/reply endpoints.
// - Mechanical proposal application: public applyProposal (and compileArtifacts) interface.
// - Raw-to-candidate normalization helper mirroring src/lib/ai/groq.ts `dropNulls`.
//
// Zero external calls on import. Uses caller-supplied `fetchImpl` for offline synthetic tests.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_BASELINE_PROMPT_PATH = path.resolve(__dirname, "../baseline_prompt.v3.md");
export const DEFAULT_GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
export const DEFAULT_TIMEOUT_MS = 25_000;

/** Load the exact verbatim system prompt block from baseline_prompt.v3.md. */
export function loadBaselineSystemPrompt(promptPath = DEFAULT_BASELINE_PROMPT_PATH) {
  const md = fs.readFileSync(promptPath, "utf8");
  const match = md.match(/```text\n([\s\S]*?)\n```/);
  if (!match) {
    throw new Error(`Could not extract verbatim system prompt block from ${promptPath}`);
  }
  return match[1];
}

/** Build the Arm A multi-turn user prompt preserving full history + prior JSON verbatim. */
export function buildArmAUserPrompt({ message, priorMessages = [], priorOutput = null }) {
  if (!priorMessages.length) {
    return ["<client_message>", message, "</client_message>"].join("\n");
  }
  const historyBlocks = priorMessages.map(
    (msg, idx) => `<prior_client_message turn="${idx + 1}">\n${msg}\n</prior_client_message>`
  );
  return [
    ...historyBlocks,
    "<previous_specification_json>",
    JSON.stringify(priorOutput, null, 2),
    "</previous_specification_json>",
    "<new_client_reply>",
    message,
    "</new_client_reply>",
  ].join("\n\n");
}

/** Create standalone Groq Arm A caller matching src/lib/ai/groq.ts parameters. */
export function createArmACaller({
  apiKey = process.env.GROQ_API_KEY?.trim() || "",
  model = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL,
  endpointUrl = DEFAULT_GROQ_URL,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  systemPrompt = loadBaselineSystemPrompt(),
  fetchImpl = globalThis.fetch,
} = {}) {
  return async function armACall({ message, priorMessages = [], priorOutput = null }) {
    if (!apiKey) {
      return { ok: false, status: 401, rawText: null, usage: null };
    }
    const payload = {
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: buildArmAUserPrompt({ message, priorMessages, priorOutput }) },
      ],
      response_format: { type: "json_object" },
      ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
    };

    const response = await fetchImpl(endpointUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify(payload),
    });

    const bodyText = await response.text();
    let parsedEnvelope = null;
    try {
      parsedEnvelope = JSON.parse(bodyText);
    } catch {
      parsedEnvelope = null;
    }

    return {
      ok: response.ok,
      status: response.status,
      headers: response.headers,
      usage: parsedEnvelope?.usage ?? null,
      rawText: response.ok ? parsedEnvelope?.choices?.[0]?.message?.content ?? "" : bodyText,
    };
  };
}

/** Create local Arm B endpoint callers for POST /api/analyse and POST /api/reply. */
export function createArmBCallers({
  baseUrl = "http://127.0.0.1:3000",
  timeoutMs = 60_000,
  fetchImpl = globalThis.fetch,
} = {}) {
  const normalized = baseUrl.replace(/\/+$/, "");

  const armBAnalyse = async ({ text }) => {
    const response = await fetchImpl(`${normalized}/api/analyse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({ text }),
    });
    const body = await response.json().catch(() => null);
    return { ok: response.ok && body?.success !== false, status: response.status, headers: response.headers, body, usage: null };
  };

  const armBReply = async ({ project, reply }) => {
    const response = await fetchImpl(`${normalized}/api/reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({ project, reply }),
    });
    const body = await response.json().catch(() => null);
    return { ok: response.ok && body?.success !== false, status: response.status, headers: response.headers, body, usage: null };
  };

  return { armBAnalyse, armBReply };
}

/**
 * Wrap the public engine `applyProposal({ project, proposal })` interface into
 * runner.mjs's mechanical `(project, proposal) => { ok, project, warnings, error }` contract.
 * Never fabricates confirmation evidence or modifies proposal fields.
 */
export function bindApplyProposal(engineApplyProposal) {
  return async function mechanicalApplyProposal(project, proposal) {
    const res = engineApplyProposal({
      project,
      proposal,
      now: new Date().toISOString(),
      revisionId: crypto.randomUUID(),
    });
    if (!res?.ok) {
      return {
        ok: false,
        error: res?.error?.message || res?.error?.code || "applyProposal failed",
        engineError: res?.error ?? null,
      };
    }
    return { ok: true, project: res.value, warnings: res.warnings ?? [] };
  };
}

/**
 * Wrap the public engine `compileArtifacts(project)` interface into a plain-text
 * brief extractor for blind rendering.
 */
export function bindCompileBrief(engineCompileArtifacts) {
  return function compileBrief(project) {
    const compiled = engineCompileArtifacts(project);
    const artifacts = compiled?.ok ? compiled.value : compiled;
    if (!artifacts) return "";
    if (typeof artifacts.brief === "string") return artifacts.brief;
    if (typeof artifacts.clientBrief === "string") return artifacts.clientBrief;
    return "";
  };
}

/**
 * Exact mirror of `dropNulls` in src/lib/ai/groq.ts so raw captured Groq JSON
 * can be faithfully reconstructed into the normalized candidate validated by Zod.
 */
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
export function dropNullsMirror(schema, value) {
  if (!isObj(schema)) return value;
  if (Array.isArray(value)) return value.map((v) => dropNullsMirror(schema.items, v));
  const { properties, required } = schema;
  if (!isObj(value) || !isObj(properties)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([k, v]) => v !== null || !(k in properties) || (Array.isArray(required) && required.includes(k)))
      .map(([k, v]) => [k, dropNullsMirror(properties[k], v)])
  );
}

/**
 * Reconstruct a normalized, Zod-validated AI candidate from a raw capture-preload.mjs
 * JSONL entry using the exact JSON Schema + Zod schema consumed by src/lib/ai/groq.ts.
 */
export function reconstructCandidate(captureEntry, zodSchema, jsonSchema, { dropNullsFn = dropNullsMirror } = {}) {
  if (!captureEntry?.content) {
    return { ok: false, error: "MISSING_RAW_CONTENT" };
  }
  let rawParsed;
  try {
    rawParsed = JSON.parse(captureEntry.content);
  } catch {
    return { ok: false, error: "INVALID_RAW_JSON" };
  }
  const normalized = dropNullsFn(jsonSchema, rawParsed);
  const validated = zodSchema.safeParse(normalized);
  if (!validated.success) {
    return { ok: false, error: "ZOD_VALIDATION_FAILED", issues: validated.error.issues, normalized };
  }
  return { ok: true, rawParsed, normalized, candidate: validated.data };
}
