// Offline validation for E6.2B — Final Benchmark Execution Readiness.
// ZERO external AI requests. Uses local 127.0.0.1 mock servers + synthetic payloads only.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  bindApplyProposal,
  bindCompileBrief,
  buildArmAUserPrompt,
  createArmACaller,
  createArmBCallers,
  dropNullsMirror,
  loadBaselineSystemPrompt,
  reconstructCandidate,
} from "./live-bindings.mjs";
import { CallBudgetController, runBenchmark } from "./runner.mjs";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRELOAD = path.join(__dirname, "capture-preload.mjs");

async function testLiveBindingsAndEnvelopes() {
  const sysPrompt = loadBaselineSystemPrompt();
  assert.ok(sysPrompt.includes("requirements-engineering assistant"));
  assert.ok(sysPrompt.includes("recommendations"));

  // Check multi-turn user prompt preserves full prior history + prior JSON verbatim.
  const uPrompt = buildArmAUserPrompt({
    message: "Add a booking form.",
    priorMessages: ["Build a restaurant site."],
    priorOutput: { projectTitle: "Bistro", confirmedItems: [{ id: "1", title: "Menu", specStatus: "actionable", quote: "site" }] },
  });
  assert.ok(uPrompt.includes('<prior_client_message turn="1">'));
  assert.ok(uPrompt.includes("Build a restaurant site."));
  assert.ok(uPrompt.includes("<previous_specification_json>"));
  assert.ok(uPrompt.includes('"projectTitle": "Bistro"'));
  assert.ok(uPrompt.includes("Add a booking form."));

  // Verify Arm A payload matches src/lib/ai/groq.ts parameters.
  let capturedArmABody = null;
  const armACall = createArmACaller({
    apiKey: "sk-FAKE_SYNTHETIC_KEY",
    fetchImpl: async (_url, init) => {
      capturedArmABody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  projectTitle: "Bistro",
                  confirmedItems: [],
                  tentativeItems: [],
                  exclusions: [],
                  supersededItems: [],
                  openQuestions: [],
                  resolvedQuestions: [],
                  recommendations: [],
                  brief: "Bistro brief",
                }),
              },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 30 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
  });

  const resA = await armACall({ message: "Build a bistro site." });
  assert.equal(resA.ok, true);
  assert.equal(capturedArmABody.model, "openai/gpt-oss-120b");
  assert.equal(capturedArmABody.reasoning_effort, "low");
  assert.deepEqual(capturedArmABody.response_format, { type: "json_object" });
  assert.equal("temperature" in capturedArmABody, false, "temperature must be omitted to match groq.ts");
  assert.equal("max_tokens" in capturedArmABody, false, "max_tokens must be omitted to match groq.ts");

  // Verify Arm B callers unpack { success: true, data: { project/proposal, warnings } } envelopes
  // and bindApplyProposal wraps the public { project, proposal } => { ok, value, warnings } interface.
  const { armBAnalyse, armBReply } = createArmBCallers({
    baseUrl: "http://127.0.0.1:3000",
    fetchImpl: async (url) => {
      if (url.endsWith("/api/analyse")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { project: { id: "p1", version: 1, items: [], decisions: [], recommendations: [] }, warnings: [] },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: { proposal: { id: "prop1", baseVersion: 1, changes: [] }, warnings: [] },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
  });

  const applyProposal = bindApplyProposal(({ project, proposal }) => ({
    ok: true,
    value: { ...project, version: proposal.baseVersion + 1, appliedProp: proposal.id },
    warnings: [],
  }));
  const compileBrief = bindCompileBrief((project) => ({
    ok: true,
    value: { brief: `Compiled v${project.version}` },
  }));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "e62b-run-"));
  try {
    const out = await runBenchmark({
      corpus: {
        cases: [
          { id: "T1", split: "held-out", status: "frozen", turns: [{ text: "Turn 1" }, { text: "Turn 2" }] },
        ],
      },
      outDir: tmpDir,
      budget: new CallBudgetController({ hardCap: 60, pacingMs: 0 }),
      maxRetriesArmA: 1,
      maxRetriesArmB: 0,
      armACall,
      armBAnalyse,
      armBReply,
      applyProposal,
      compileBrief,
    });
    assert.equal(out.telemetry.arms.A.turnsCompleted, 2);
    assert.equal(out.telemetry.arms.B.turnsCompleted, 2);
    const finalB = JSON.parse(fs.readFileSync(path.join(tmpDir, "states/T1_armB_t2.json"), "utf8"));
    assert.equal(finalB.version, 2);
    assert.equal(finalB.appliedProp, "prop1");
    assert.ok(fs.readFileSync(path.join(tmpDir, "scoring_packet.md"), "utf8").includes("Compiled v2"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log("PASS: live-bindings.mjs (Arm A params/history, Arm B envelopes, applyProposal, compileBrief)");
}

function testRawCandidateReconstruction() {
  const schema = {
    type: "object",
    required: ["items", "requiredNullable"],
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          required: ["title"],
          properties: {
            title: { type: "string" },
            note: { type: "string" },
          },
        },
      },
      optionalField: { type: "string" },
      requiredNullable: { type: "string" },
    },
  };

  const rawContent = JSON.stringify({
    items: [{ title: "Menu page", note: null }],
    optionalField: null,
    requiredNullable: null,
  });

  const normalized = dropNullsMirror(schema, JSON.parse(rawContent));
  assert.deepEqual(normalized, {
    items: [{ title: "Menu page" }],
    requiredNullable: null,
  });

  const mockZod = {
    safeParse: (v) =>
      Array.isArray(v?.items) && v.items.every((i) => typeof i.title === "string" && !("note" in i))
        ? { success: true, data: v }
        : { success: false, error: { issues: [{ message: "invalid" }] } },
  };

  const ok = reconstructCandidate({ content: rawContent }, mockZod, schema);
  assert.equal(ok.ok, true);
  assert.equal("optionalField" in ok.candidate, false);
  assert.equal(ok.candidate.requiredNullable, null);

  assert.equal(reconstructCandidate({ content: "{broken" }, mockZod, schema).error, "INVALID_RAW_JSON");
  assert.equal(reconstructCandidate({ content: null }, mockZod, schema).error, "MISSING_RAW_CONTENT");

  console.log("PASS: raw-to-candidate normalization & validation reconstruction (dropNulls parity)");
}

async function testCrossProcessBudget60() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "e62b-cap-"));
  const budgetFile = path.join(tmpDir, "budget.jsonl");
  const logFile = path.join(tmpDir, "capture.jsonl");
  let serverHits = 0;

  const server = http.createServer((_req, res) => {
    serverHits += 1;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: "{}" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/openai/v1/chat/completions`;

  try {
    const runWorker = (source, count) =>
      execFileAsync(
        process.execPath,
        [
          "--import",
          PRELOAD,
          "--input-type=module",
          "-e",
          `
            let ok = 0, blocked = 0;
            for (let i = 0; i < ${count}; i++) {
              try {
                const r = await fetch(${JSON.stringify(url)}, {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Authorization: "Bearer sk-FAKE" },
                  body: JSON.stringify({ model: "openai/gpt-oss-120b", messages: [{ role: "user", content: "${source}-" + i }] })
                });
                await r.text();
                ok++;
              } catch (e) {
                if (e.code === "BUDGET_EXCEEDED") blocked++;
                else throw e;
              }
            }
            console.log(JSON.stringify({ source: "${source}", ok, blocked }));
          `,
        ],
        {
          env: {
            ...process.env,
            BENCHMARK_CAPTURE_LOG: logFile,
            BENCHMARK_CAPTURE_HOSTS: `127.0.0.1:${port}`,
            BENCHMARK_BUDGET_FILE: budgetFile,
            BENCHMARK_BUDGET_CAP: "60",
            BENCHMARK_CAPTURE_SOURCE: source,
          },
        }
      );

    // Run runner process (Arm A: 30) and server process (Arm B + retries: 35) CONCURRENTLY.
    const [resA, resB] = await Promise.all([runWorker("runner-armA", 30), runWorker("server-armB-and-retries", 35)]);
    const statsA = JSON.parse(resA.stdout.trim());
    const statsB = JSON.parse(resB.stdout.trim());

    assert.equal(statsA.ok + statsB.ok, 60, "Exactly 60 outbound calls allowed across both processes");
    assert.equal(statsA.blocked + statsB.blocked, 5, "Remaining 5 calls must be blocked before network");
    assert.equal(serverHits, 60, "Mock server must never receive call #61");

    const budgetLines = fs.readFileSync(budgetFile, "utf8").trim().split("\n");
    assert.equal(budgetLines.length, 60);

    console.log("PASS: cross-process 60-call hard budget (concurrent runner + server processes, 60 sent / 5 blocked)");
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function testRetryAfterAndNoDoubleRetry() {
  const waits = [];
  let clock = 0;
  const budget = new CallBudgetController({
    hardCap: 60,
    pacingMs: 1000,
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
  });

  let armBAttempts = 0;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "e62b-policy-"));
  try {
    const out = await runBenchmark({
      corpus: {
        cases: [{ id: "P1", split: "held-out", status: "frozen", turns: [{ text: "t1" }] }],
      },
      outDir: tmpDir,
      budget,
      maxRetriesArmA: 1,
      maxRetriesArmB: 0,
      armACall: async ({ attempt }) => {
        if (attempt === 0) {
          return { ok: false, status: 429, headers: new Headers({ "retry-after": "3" }), rawText: "rate limited" };
        }
        return {
          ok: true,
          status: 200,
          rawText: JSON.stringify({
            projectTitle: "P1",
            confirmedItems: [],
            tentativeItems: [],
            exclusions: [],
            supersededItems: [],
            openQuestions: [],
            resolvedQuestions: [],
            recommendations: [],
            brief: "ok",
          }),
        };
      },
      armBAnalyse: async () => {
        armBAttempts += 1;
        return { ok: false, status: 502, body: { success: false, error: { code: "BAD_OUTPUT" } } };
      },
      armBReply: async () => ({ ok: false, status: 500 }),
      applyProposal: async () => ({ ok: false, error: "unused" }),
    });

    assert.equal(waits[0], 3000, "Retry-After: 3s must override 1s pacing wait");
    assert.equal(armBAttempts, 1, "maxRetriesArmB: 0 must prevent double-retry on top of groq.ts");
    assert.equal(out.telemetry.arms.A.turnsCompleted, 1);
    assert.equal(out.telemetry.arms.B.failures.PROVIDER_ERROR, 1);
    console.log("PASS: Retry-After honoring and Arm B no-double-retry policy");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

await testLiveBindingsAndEnvelopes();
testRawCandidateReconstruction();
await testCrossProcessBudget60();
await testRetryAfterAndNoDoubleRetry();
console.log("\nALL E6.2B READINESS CHECKS PASSED (0 external AI requests).");
