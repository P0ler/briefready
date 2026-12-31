// BriefReady E6 — Live/Offline Benchmark Entrypoint (uses repo-installed `jiti`).
// Loads actual repository engine exports (`applyProposal`, `compileArtifacts`),
// Zod contracts (`ExtractionDraftSchema`, `ReplyDraftSchema`), and `dropNulls`
// with ZERO new dependencies and ZERO repository modifications.
//
// Refuses live external AI requests unless `--mode live --confirm-live` is supplied.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  bindApplyProposal,
  bindCompileBrief,
  createArmACaller,
  createArmBCallers,
  reconstructCandidate,
} from "./live-bindings.mjs";
import {
  CallBudgetController,
  DEFAULT_PACING_MS,
  HARD_CALL_BUDGET,
  runBenchmark,
} from "./runner.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CORPUS_PATH = path.resolve(__dirname, "../corpus.v3.json");

/** Load real TypeScript exports from the BriefReady repository using installed `jiti`. */
export async function loadRepoBindings(repoRoot) {
  const resolvedRoot = path.resolve(repoRoot);
  const pkgPath = path.join(resolvedRoot, "package.json");
  if (!fs.existsSync(pkgPath)) {
    throw new Error(`package.json not found at ${pkgPath}`);
  }
  const req = createRequire(pkgPath);
  const { createJiti } = req("jiti");
  const jiti = createJiti(pkgPath, {
    alias: { "@": path.join(resolvedRoot, "src") },
  });

  const [engine, contracts, groqMod, zodMod] = await Promise.all([
    jiti.import("@/lib/engine"),
    jiti.import("@/lib/contracts"),
    jiti.import("@/lib/ai/groq"),
    jiti.import("zod"),
  ]);

  return {
    jiti,
    engine,
    contracts,
    dropNulls: groqMod.dropNulls,
    toJSONSchema: zodMod.z.toJSONSchema,
    reconstructFromCapture: (captureEntry, kind) => {
      const schema = kind === "reply" ? contracts.ReplyDraftSchema : contracts.ExtractionDraftSchema;
      return reconstructCandidate(captureEntry, schema, zodMod.z.toJSONSchema(schema), {
        dropNullsFn: groqMod.dropNulls,
      });
    },
  };
}

function parseArgs(argv) {
  const args = {
    repo: process.cwd(),
    corpus: DEFAULT_CORPUS_PATH,
    out: path.resolve(__dirname, "../runs", `run-${Date.now()}`),
    baseUrl: "http://127.0.0.1:3000",
    budgetFile: path.resolve(__dirname, "../runs", "shared_budget.jsonl"),
    budgetCap: HARD_CALL_BUDGET,
    pacingMs: DEFAULT_PACING_MS,
    includeDrafts: false,
    mode: "check",
    confirmLive: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--repo") args.repo = argv[++i];
    else if (a === "--corpus") args.corpus = argv[++i];
    else if (a === "--out") args.out = argv[++i];
    else if (a === "--base-url") args.baseUrl = argv[++i];
    else if (a === "--budget-file") args.budgetFile = argv[++i];
    else if (a === "--budget-cap") args.budgetCap = Number(argv[++i]);
    else if (a === "--pacing-ms") args.pacingMs = Number(argv[++i]);
    else if (a === "--include-drafts") args.includeDrafts = true;
    else if (a === "--mode") args.mode = argv[++i];
    else if (a === "--confirm-live") args.confirmLive = true;
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const bindings = await loadRepoBindings(args.repo);

  if (args.mode === "check") {
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: "check",
          repo: path.resolve(args.repo),
          engineExports: ["applyProposal", "compileArtifacts", "createProjectState", "buildProposalFromReply"].filter(
            (k) => typeof bindings.engine[k] === "function"
          ),
          contractExports: ["ExtractionDraftSchema", "ReplyDraftSchema"].filter((k) => !!bindings.contracts[k]),
          dropNullsLoaded: typeof bindings.dropNulls === "function",
        },
        null,
        2
      )
    );
    return;
  }

  if (args.mode !== "live" || !args.confirmLive) {
    throw new Error("Live execution refused. Pass `--mode live --confirm-live` only after explicit approval.");
  }

  if (!process.env.GROQ_API_KEY?.trim()) {
    throw new Error("GROQ_API_KEY is required in the environment for live mode.");
  }

  fs.mkdirSync(path.dirname(args.budgetFile), { recursive: true });
  const corpus = JSON.parse(fs.readFileSync(args.corpus, "utf8"));
  const budget = new CallBudgetController({
    hardCap: args.budgetCap,
    pacingMs: args.pacingMs,
    budgetFile: args.budgetFile,
  });

  const { armBAnalyse, armBReply } = createArmBCallers({ baseUrl: args.baseUrl });
  const armACall = createArmACaller({ apiKey: process.env.GROQ_API_KEY.trim() });

  const result = await runBenchmark({
    corpus,
    outDir: args.out,
    includeDrafts: args.includeDrafts,
    budget,
    maxRetriesArmA: 1,
    maxRetriesArmB: 0, // src/lib/ai/groq.ts already performs up to 1 internal retry.
    armACall,
    armBAnalyse,
    armBReply,
    applyProposal: bindApplyProposal(bindings.engine.applyProposal),
    compileBrief: bindCompileBrief(bindings.engine.compileArtifacts),
  });

  console.log(JSON.stringify({ ok: true, outDir: args.out, telemetry: result.telemetry }, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
