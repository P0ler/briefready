// Offline validation for E6 benchmark harness (ZERO external AI requests).
// Validates:
// 1. capture-preload.mjs via a real child process (`node --import`) + local 127.0.0.1 HTTP mock server.
// 2. blind-render.mjs neutrality and preservation of exact wording/contradictions/duplicates.
// 3. runner.mjs multi-turn state, mechanical applyProposal, retries, pacing,
//    60-call hard cap, failure classification, telemetry, retention & blind packet output.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const execFileAsync = promisify(execFile);
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { adaptArmAForBlindRender, adaptArmBForBlindRender, renderNeutral } from "./blind-render.mjs";
import { CallBudgetController, HARD_CALL_BUDGET, runBenchmark } from "./runner.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRELOAD = path.join(__dirname, "capture-preload.mjs");
const SECRET_KEY = "sk-FAKE_BENCHMARK_TEST_KEY_DO_NOT_LOG_987654";

async function testCapturePreload() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "e6-cap-"));
  const logPath = path.join(tmpDir, "capture.jsonl");
  let serverHits = 0;

  const sampleCandidate = JSON.stringify({
    items: [{ id: "i1", title: "Menu page", commitment: "confirmed", note: null }],
    decisions: [],
  });

  const server = http.createServer((req, res) => {
    serverHits += 1;
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (serverHits === 1) {
        // Simulate HTTP 400 retryable provider response.
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "schema mismatch" } }));
        return;
      }
      // Second call succeeds with raw candidate JSON + usage telemetry.
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content: sampleCandidate } }],
          usage: { prompt_tokens: 120, completion_tokens: 45 },
        })
      );
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const mockUrl = `http://127.0.0.1:${port}/openai/v1/chat/completions?apiKey=${SECRET_KEY}`;

  try {
    const childCode = `
      const body = JSON.stringify({
        model: "openai/gpt-oss-120b",
        messages: [{ role: "user", content: "synthetic" }],
        response_format: { type: "json_schema", json_schema: { name: "extraction", strict: true, schema: {} } }
      });
      const headers = { "Content-Type": "application/json", Authorization: "Bearer ${SECRET_KEY}" };
      const r1 = await fetch(${JSON.stringify(mockUrl)}, { method: "POST", headers, body });
      const t1 = await r1.text();
      if (r1.status !== 400 || !t1.includes("schema mismatch")) throw new Error("r1 broken");
      const r2 = await fetch(${JSON.stringify(mockUrl)}, { method: "POST", headers, body });
      const j2 = await r2.json();
      if (!j2.choices?.[0]?.message?.content?.includes("Menu page")) throw new Error("r2 consumption broken");
    `;

    await execFileAsync(process.execPath, ["--import", PRELOAD, "--input-type=module", "-e", childCode], {
      env: {
        ...process.env,
        BENCHMARK_CAPTURE_LOG: logPath,
        BENCHMARK_CAPTURE_HOSTS: `127.0.0.1:${port}`,
      },
    });

    const rawLog = fs.readFileSync(logPath, "utf8");
    const lines = rawLog.trim().split("\n").map((l) => JSON.parse(l));

    assert.equal(lines.length, 2, "Expected 2 captured records (attempt 0 + retry 1)");
    assert.equal(lines[0].seq, 1);
    assert.equal(lines[0].retryAttempt, 0);
    assert.equal(lines[0].status, 400);
    assert.equal(lines[0].schemaName, "extraction");
    assert.equal(lines[1].seq, 2);
    assert.equal(lines[1].retryAttempt, 1);
    assert.equal(lines[1].callSignature, lines[0].callSignature, "Retry signature must match");
    assert.equal(lines[1].status, 200);
    assert.equal(lines[1].finishReason, "stop");
    assert.deepEqual(lines[1].usage, { prompt_tokens: 120, completion_tokens: 45 });
    // Faithful reconstruction of raw pre-dropNulls AI candidate.
    assert.deepEqual(JSON.parse(lines[1].content), JSON.parse(sampleCandidate));
    // Credential safety: no secret key, no Authorization header, no query param secret.
    assert.equal(rawLog.includes(SECRET_KEY), false, "Secret key leaked into capture log!");
    assert.equal(rawLog.toLowerCase().includes("authorization"), false, "Authorization leaked into capture log!");
    assert.equal(rawLog.includes("?apiKey"), false, "Query param leaked into capture log!");

    console.log("PASS: capture-preload.mjs (capture, consumption, retries, credential redaction, reconstruction)");
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function testBlindRenderer() {
  const armA = adaptArmAForBlindRender({
    projectTitle: "Acme Cafe",
    confirmedItems: [
      { id: "a1", title: "Online payments enabled", specStatus: "actionable", quote: "No online payments." },
    ],
    tentativeItems: [{ id: "a2", title: "Maybe loyalty card", quote: "Maybe loyalty card" }],
    exclusions: [{ id: "a3", title: "No online payments", quote: "No online payments." }],
    supersededItems: [],
    openQuestions: [
      { id: "q1", question: "What is the launch date?", impact: "quote-blocking", quote: null },
      { id: "q2", question: "What is the launch date?", impact: "detail", quote: null },
    ],
    recommendations: [{ title: "SSL", description: "Use HTTPS" }],
    brief: "Client confirmed online payments and excluded online payments.",
  });

  const armB = adaptArmBForBlindRender(
    {
      items: [
        { id: "item_123", title: "Menu page", commitment: "confirmed", specStatus: "actionable", lifecycle: "active", evidence: [{ sourceId: "s1", quote: "Need a menu page", start: 0, end: 16 }] },
        { id: "item_456", title: "Old PDF menu", commitment: "confirmed", specStatus: "actionable", lifecycle: "superseded", evidence: [] },
      ],
      decisions: [
        { id: "dec_9", question: "Which CMS?", status: "open", lifecycle: "active", impact: "effort-shaping", evidence: [] },
      ],
      recommendations: [{ id: "rec_1", title: "Analytics", description: "Add basic analytics" }],
    },
    "Build a menu page."
  );

  // Neutral IDs, no identifying Arm/schema labels.
  assert.match(armA.sampleId, /^SAMPLE-[0-9A-F]{6}$/);
  assert.match(armB.sampleId, /^SAMPLE-[0-9A-F]{6}$/);
  assert.equal(armA.markdown.includes("armA"), false);
  assert.equal(armA.markdown.includes("confirmedItems"), false);
  assert.equal(armB.markdown.includes("item_123"), false);
  assert.equal(armB.markdown.includes("ProjectState"), false);
  // Preserves exact wording, contradictions, and duplicate questions.
  assert.equal(armA.markdown.includes("Online payments enabled"), true);
  assert.equal(armA.markdown.includes("No online payments"), true);
  assert.equal((armA.markdown.match(/What is the launch date\?/g) || []).length, 2, "Duplicate questions must be preserved");
  assert.equal(armB.markdown.includes("Old PDF menu"), true, "Superseded items preserved");

  // Direct smoke check for empty/missing fields.
  const empty = renderNeutral({});
  assert.equal(empty.markdown.includes("(none)"), true);

  console.log("PASS: blind-render.mjs (neutrality, exact wording, duplicates, contradictions preserved)");
}

async function testRunner() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "e6-run-"));
  try {
    const corpus = {
      cases: [
        {
          id: "C1",
          split: "held-out",
          status: "frozen",
          turns: [{ text: "Build a cafe site. Budget INR 20,000." }, { text: "Add a contact form." }],
        },
        {
          id: "C2",
          split: "held-out",
          status: "frozen",
          turns: [{ text: "Logo design." }, { text: "Make it minimalist." }],
        },
        {
          id: "DRAFT1",
          split: "held-out",
          status: "draft-pending-ai-merge",
          turns: [{ text: "Should be skipped by default." }],
        },
      ],
    };

    const sleepCalls = [];
    let clock = 0;
    const budget = new CallBudgetController({
      hardCap: HARD_CALL_BUDGET,
      pacingMs: 1000,
      now: () => clock,
      sleep: async (ms) => {
        sleepCalls.push(ms);
        clock += ms;
      },
    });

    const makeBaseline = (title, turn) => ({
      projectTitle: title,
      confirmedItems: [{ id: `i${turn}`, title: `Req t${turn}`, specStatus: "actionable", quote: "quote" }],
      tentativeItems: [],
      exclusions: [],
      supersededItems: [],
      openQuestions: [],
      resolvedQuestions: [],
      recommendations: [],
      brief: `Brief turn ${turn}`,
    });

    const applyCalls = [];
    const result = await runBenchmark({
      corpus,
      outDir: tmpDir,
      budget,
      armACall: async ({ caseId, turn, attempt }) => {
        if (caseId === "C1" && turn === 1 && attempt === 0) {
          // Simulate malformed JSON -> triggers bounded retry #1.
          return { ok: true, status: 200, rawText: "{not-json", usage: { prompt_tokens: 10, completion_tokens: 2 } };
        }
        if (caseId === "C2" && turn === 1) {
          // Simulate timeout -> blocks C2 turn 2 in Arm A.
          const err = new Error("timed out");
          err.name = "TimeoutError";
          throw err;
        }
        return { ok: true, status: 200, rawText: JSON.stringify(makeBaseline(caseId, turn)), usage: { prompt_tokens: 50, completion_tokens: 20 } };
      },
      armBAnalyse: async ({ caseId }) => ({
        ok: true,
        status: 200,
        usage: { prompt_tokens: 60, completion_tokens: 25 },
        body: { project: { id: caseId, version: 1, items: [{ id: "i1", title: "Base", commitment: "confirmed", lifecycle: "active", evidence: [] }], decisions: [], recommendations: [] } },
      }),
      armBReply: async ({ project, reply }) => ({
        ok: true,
        status: 200,
        usage: { prompt_tokens: 70, completion_tokens: 30 },
        body: { proposal: { baseVersion: project.version, reply } },
      }),
      applyProposal: async (project, proposal) => {
        applyCalls.push({ id: project.id, baseVersion: proposal.baseVersion });
        return {
          ok: true,
          project: {
            ...project,
            version: project.version + 1,
            items: [...project.items, { id: `i${project.version + 1}`, title: proposal.reply, commitment: "confirmed", lifecycle: "active", evidence: [] }],
          },
        };
      },
      compileBrief: (s) => `Compiled v${s.version}`,
    });

    assert.equal(result.telemetry.casesSelected, 2);
    assert.deepEqual(result.telemetry.casesSkippedDraft, ["DRAFT1"]);
    assert.equal(result.telemetry.arms.A.turnsCompleted, 2);
    assert.equal(result.telemetry.arms.A.retries, 1);
    assert.equal(result.telemetry.arms.A.failures.TIMEOUT, 1);
    assert.equal(result.telemetry.arms.A.failures.BLOCKED_BY_PRIOR_TURN, 1);
    assert.equal(result.telemetry.arms.B.turnsCompleted, 4);
    assert.equal(applyCalls.length, 2, "Arm B must mechanically apply proposals on both replies");
    assert.ok(sleepCalls.length > 0 && sleepCalls.every((w) => w === 1000), "Pacing wait must be enforced between calls");
    assert.equal(result.blindCount, 3, "C1(A,B) + C2(B) = 3 blind entries");

    // Verify retained output files.
    for (const f of ["raw_responses.jsonl", "events.jsonl", "scoring_packet.md", "unblinding_key.json", "telemetry.json", "case_results.json"]) {
      assert.equal(fs.existsSync(path.join(tmpDir, f)), true, `Missing artifact ${f}`);
    }
    const packet = fs.readFileSync(path.join(tmpDir, "scoring_packet.md"), "utf8");
    assert.equal(packet.includes("Arm A"), false, "Blind packet must not expose arm identity");
    assert.equal(packet.includes("Arm B"), false, "Blind packet must not expose arm identity");

    // Verify hard 60-call budget enforcement.
    const capBudget = new CallBudgetController({ hardCap: 60, pacingMs: 0 });
    for (let i = 0; i < 60; i++) await capBudget.acquire();
    await assert.rejects(() => capBudget.acquire(), (err) => err.code === "BUDGET_EXCEEDED");

    console.log("PASS: runner.mjs (multi-turn, mechanical apply, retry, pacing, 60-call hard cap, failure classes, telemetry, blind packet)");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

await testCapturePreload();
testBlindRenderer();
await testRunner();
console.log("\nALL HARNESS VALIDATION CHECKS PASSED (0 external AI requests).");
