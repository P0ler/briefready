// Offline End-to-End Integration Dry Run (ZERO external AI requests).
// Exercises the REAL stack:
// - `jiti` loading `@/lib/engine`, `@/lib/contracts`, `@/lib/ai/groq`, `@/lib/server/{analyse,reply}`
// - Separate child API server process preloaded with `capture-preload.mjs`
// - Shared cross-process `BENCHMARK_BUDGET_FILE` (cap = 60) across runner (Arm A) and server (Arm B)
// - Synthetic Groq provider JSON (including `null` optional fields) on local 127.0.0.1 mock
// - Mechanical `applyProposal` + `compileArtifacts` + faithful raw-to-candidate reconstruction
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRepoBindings } from "./launch.mjs";
import { bindApplyProposal, bindCompileBrief, createArmACaller, createArmBCallers } from "./live-bindings.mjs";
import { CallBudgetController, runBenchmark } from "./runner.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRELOAD = path.join(__dirname, "capture-preload.mjs");
const REPO_ROOT = process.argv[2] || process.cwd();
const SECRET_KEY = "sk-DRY_RUN_SYNTHETIC_KEY_NOT_REAL";

const TURN1_TEXT = "I need a modern restaurant website. Customers should be able to order food. Budget is INR 20,000. We don't need online payments for now.";
const TURN2_TEXT = "Customers should order through WhatsApp.";

function makeSyntheticExtraction() {
  return {
    projectTitle: "Restaurant Website",
    items: [
      {
        tempId: "item_1",
        title: "Restaurant website",
        description: "Modern restaurant website for customers to browse and order food.",
        commitment: "confirmed",
        specStatus: "actionable",
        evidenceQuotes: ["I need a modern restaurant website."],
        linkedDecisionTempIds: ["dec_1"],
      },
      {
        tempId: "item_2",
        title: "Online payments",
        description: "Excluded for now per client.",
        commitment: "excluded",
        specStatus: "actionable",
        evidenceQuotes: ["We don't need online payments for now."],
        linkedDecisionTempIds: [],
      },
    ],
    decisions: [
      {
        tempId: "dec_1",
        title: "Ordering method",
        question: "How should customers place food orders?",
        linkedItemTempIds: ["item_1"],
        evidenceQuotes: ["Customers should be able to order food."],
        origin: "ambiguity",
        impact: "quote-blocking",
        options: [
          { tempId: "opt_whatsapp", label: "WhatsApp" },
          { tempId: "opt_checkout", label: "Website checkout" },
        ],
      },
    ],
    dependencies: [],
    recommendations: [],
  };
}

function makeSyntheticReply(userPromptText) {
  let decId = null;
  let optId = null;
  const jsonStart = userPromptText.indexOf("{");
  const jsonEnd = userPromptText.lastIndexOf("}");
  if (jsonStart !== -1 && jsonEnd > jsonStart) {
    try {
      const decs = JSON.parse(userPromptText.slice(jsonStart, jsonEnd + 1))?.decisions || [];
      const orderDec = decs.find((d) => /place food orders|ordering/i.test(d.question || d.title || ""));
      if (orderDec) {
        decId = orderDec.id;
        optId = orderDec.options?.find((o) => /whatsapp/i.test(o.label))?.id ?? null;
      }
    } catch {
      // Fall back to empty resolutions if prompt format differs.
    }
  }

  return {
    summary: "Client confirmed WhatsApp ordering.",
    newItems: [
      {
        tempId: "item_new_1",
        title: "WhatsApp ordering",
        description: "Orders placed through WhatsApp.",
        commitment: "confirmed",
        specStatus: "actionable",
        evidenceQuotes: ["Customers should order through WhatsApp."],
        linkedDecisionTempIds: [],
      },
    ],
    itemUpdates: [],
    decisionResolutions:
      decId && optId
        ? [
            {
              targetDecisionId: decId,
              selectedOptionId: optId,
              customAnswerText: null,
              evidenceQuotes: ["Customers should order through WhatsApp."],
            },
          ]
        : [],
    newDecisions: [],
    newRecommendations: [],
  };
}

function makeSyntheticArmA(turn) {
  return {
    projectTitle: "Restaurant Website",
    confirmedItems: [
      { id: "a1", title: turn === 1 ? "Restaurant website" : "WhatsApp ordering", specStatus: "actionable", quote: turn === 1 ? "I need a modern restaurant website." : "Customers should order through WhatsApp." },
    ],
    tentativeItems: [],
    exclusions: [{ id: "e1", title: "Online payments", quote: "We don't need online payments for now." }],
    supersededItems: [],
    openQuestions: turn === 1 ? [{ id: "q1", question: "How should customers place food orders?", impact: "quote-blocking", quote: null }] : [],
    resolvedQuestions: turn === 2 ? [{ id: "q1", question: "How should customers place food orders?", answer: "WhatsApp", quote: "Customers should order through WhatsApp." }] : [],
    recommendations: [],
    brief: `Synthetic Arm A brief turn ${turn}.`,
  };
}

async function startMockProvider() {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const parsed = JSON.parse(body || "{}");
      const schemaName = parsed.response_format?.json_schema?.name || "baseline";
      const userText = parsed.messages?.[1]?.content || "";
      let content;
      if (schemaName === "extraction") {
        content = JSON.stringify(makeSyntheticExtraction());
      } else if (schemaName === "reply_changes") {
        content = JSON.stringify(makeSyntheticReply(userText));
      } else {
        content = JSON.stringify(makeSyntheticArmA(userText.includes("<new_client_reply>") ? 2 : 1));
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content } }],
          usage: { prompt_tokens: 150, completion_tokens: 80 },
        })
      );
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

async function waitForServer(url, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${url}/health`);
      if (r.ok) return;
    } catch {
      // Retry until ready.
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Child API server did not become ready in time");
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "e6-dryrun-"));
  const budgetFile = path.join(tmpDir, "shared_budget.jsonl");
  const captureLog = path.join(tmpDir, "raw_capture.jsonl");
  const redirectPreload = path.join(tmpDir, "redirect-groq.mjs");
  const serverScript = path.join(tmpDir, "server.mjs");
  const outDir = path.join(tmpDir, "run");

  const mockProvider = await startMockProvider();
  const mockPort = mockProvider.address().port;
  const mockGroqUrl = `http://127.0.0.1:${mockPort}/openai/v1/chat/completions`;

  // Offline-only URL redirector installed BEFORE capture-preload.mjs so capture-preload
  // intercepts the exact `api.groq.com` fetch while routing bytes to 127.0.0.1 mock.
  fs.writeFileSync(
    redirectPreload,
    `
const orig = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const u = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (u.includes("api.groq.com")) {
    return orig(${JSON.stringify(mockGroqUrl)}, init);
  }
  return orig(input, init);
};
`
  );

  // Separate child server process executing the REAL handleAnalyse / handleReply handlers.
  fs.writeFileSync(
    serverScript,
    `
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";

const repoRoot = ${JSON.stringify(REPO_ROOT)};
const req = createRequire(path.join(repoRoot, "package.json"));
const { createJiti } = req("jiti");
const jiti = createJiti(path.join(repoRoot, "package.json"), { alias: { "@": path.join(repoRoot, "src") } });
const { handleAnalyse } = await jiti.import("@/lib/server/analyse");
const { handleReply } = await jiti.import("@/lib/server/reply");

const server = http.createServer(async (req, res) => {
  if (req.url === "/health") {
    res.writeHead(200); res.end("ok"); return;
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const request = new Request("http://127.0.0.1" + req.url, {
    method: req.method,
    headers: { "content-type": "application/json", "x-forwarded-for": "127.0.0.1" },
    body: body.length ? body : undefined,
  });
  const response = req.url === "/api/analyse" ? await handleAnalyse(request) : await handleReply(request);
  res.writeHead(response.status, { "Content-Type": response.headers.get("content-type") || "application/json" });
  res.end(await response.text());
});

server.listen(0, "127.0.0.1", () => {
  console.log("PORT=" + server.address().port);
});
`
  );

  let serverProc = null;
  try {
    serverProc = spawn(
      process.execPath,
      ["--import", redirectPreload, "--import", PRELOAD, serverScript],
      {
        env: {
          ...process.env,
          GROQ_API_KEY: SECRET_KEY,
          GROQ_MODEL: "openai/gpt-oss-120b",
          BENCHMARK_CAPTURE_LOG: captureLog,
          BENCHMARK_BUDGET_FILE: budgetFile,
          BENCHMARK_BUDGET_CAP: "60",
          BENCHMARK_CAPTURE_SOURCE: "server",
        },
        stdio: ["ignore", "pipe", "pipe"],
      }
    );

    const apiBaseUrl = await new Promise((resolve, reject) => {
      let buf = "";
      let errBuf = "";
      serverProc.stdout.on("data", (d) => {
        buf += d.toString();
        const m = buf.match(/PORT=(\d+)/);
        if (m) resolve(`http://127.0.0.1:${m[1]}`);
      });
      serverProc.stderr.on("data", (d) => (errBuf += d.toString()));
      serverProc.on("exit", (code) => reject(new Error(`Server exited early (${code}): ${errBuf}`)));
    });

    await waitForServer(apiBaseUrl);

    const bindings = await loadRepoBindings(REPO_ROOT);
    const { armBAnalyse, armBReply } = createArmBCallers({ baseUrl: apiBaseUrl });

    // Arm A caller writes into the same shared budget file via a minimal wrapper so
    // runner + child server share exact global accounting.
    const armACallRaw = createArmACaller({
      apiKey: SECRET_KEY,
      endpointUrl: mockGroqUrl,
    });
    const armACall = async (ctx) => {
      const slot = fs.existsSync(budgetFile) ? fs.readFileSync(budgetFile, "utf8").trim().split("\n").filter(Boolean).length + 1 : 1;
      fs.appendFileSync(
        budgetFile,
        JSON.stringify({ slot, pid: process.pid, source: "runner-armA", schemaName: "baseline", timestamp: new Date().toISOString() }) + "\n"
      );
      return armACallRaw(ctx);
    };

    const corpus = {
      cases: [
        {
          id: "DRY1",
          split: "regression",
          status: "frozen",
          turns: [{ text: TURN1_TEXT }, { text: TURN2_TEXT }],
        },
      ],
    };

    const result = await runBenchmark({
      corpus,
      outDir,
      budget: new CallBudgetController({ hardCap: 60, pacingMs: 0, budgetFile }),
      maxRetriesArmA: 1,
      maxRetriesArmB: 0,
      armACall,
      armBAnalyse,
      armBReply,
      applyProposal: bindApplyProposal(bindings.engine.applyProposal),
      compileBrief: bindCompileBrief(bindings.engine.compileArtifacts),
    });

    const eventsLog = fs.existsSync(path.join(outDir, "events.jsonl")) ? fs.readFileSync(path.join(outDir, "events.jsonl"), "utf8") : "";
    assert.equal(result.telemetry.arms.A.turnsCompleted, 2, `Arm A failed: ${eventsLog}`);
    assert.equal(result.telemetry.arms.B.turnsCompleted, 2, `Arm B failed: ${eventsLog}`);

    // Verify real engine state progression & exclusion preservation.
    const stateT1 = JSON.parse(fs.readFileSync(path.join(outDir, "states/DRY1_armB_t1.json"), "utf8"));
    const stateT2 = JSON.parse(fs.readFileSync(path.join(outDir, "states/DRY1_armB_t2.json"), "utf8"));
    assert.equal(stateT1.version, 1);
    assert.equal(stateT2.version, 2, "Mechanical applyProposal must advance version 1 -> 2");
    assert.ok(stateT2.items.some((i) => i.title === "WhatsApp ordering"), "New item applied");
    assert.ok(stateT2.items.some((i) => i.title === "Online payments" && i.commitment === "excluded"), "Exclusion preserved");

    // Verify cross-process budget file recorded exactly 4 outbound calls (2 Arm A + 2 Arm B).
    const budgetEntries = fs.readFileSync(budgetFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(budgetEntries.length, 4, "Expected exactly 4 shared-budget slots (2 Arm A + 2 Arm B)");
    assert.deepEqual(
      budgetEntries.map((e) => e.source).sort(),
      ["runner-armA", "runner-armA", "server", "server"]
    );

    // Verify capture-preload.mjs recorded both server-side Groq calls with ZERO credential leakage
    // and that captured raw JSON reconstructs faithfully through repo dropNulls + Zod schemas.
    const rawLogText = fs.readFileSync(captureLog, "utf8");
    assert.equal(rawLogText.includes(SECRET_KEY), false, "Secret key leaked into capture log!");
    assert.equal(rawLogText.toLowerCase().includes("authorization"), false, "Authorization leaked!");

    const captures = rawLogText.trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(captures.length, 2, "Expected 2 captured server-side Groq calls");
    const recAnalyse = bindings.reconstructFromCapture(captures[0], "extraction");
    const recReply = bindings.reconstructFromCapture(captures[1], "reply");
    assert.equal(recAnalyse.ok, true, "Captured analyse raw JSON must reconstruct cleanly via dropNulls + Zod");
    assert.equal(recReply.ok, true, "Captured reply raw JSON must reconstruct cleanly via dropNulls + Zod");

    console.log(
      JSON.stringify(
        {
          ok: true,
          armATurnsCompleted: result.telemetry.arms.A.turnsCompleted,
          armBTurnsCompleted: result.telemetry.arms.B.turnsCompleted,
          armBVersionTransition: `${stateT1.version} -> ${stateT2.version}`,
          sharedBudgetSlotsUsed: budgetEntries.length,
          sharedBudgetCap: 60,
          serverCaptures: captures.length,
          reconstructedExtractionOk: recAnalyse.ok,
          reconstructedReplyOk: recReply.ok,
          credentialLeakDetected: false,
          externalAiRequests: 0,
        },
        null,
        2
      )
    );
  } finally {
    if (serverProc) serverProc.kill("SIGTERM");
    mockProvider.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
