import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { UnrecoverableError } from "bullmq";
import {
  createOpenAIClient,
  stripUnsupportedStrictSchemaKeywords,
} from "../openai.client.js";
import {
  FACT_SHEET_SCHEMA,
  FACT_SHEET_COMPACT_SCHEMA,
  FactSheetExtractionError,
  extractFactSheet,
} from "../fact.sheet.js";
import { runRagPipeline } from "../pipeline.js";
import { stripRemainingItemFailures, verifyAndRepair } from "../repairer.js";
import { runQualityChecks } from "../gates.js";
import { createEmbedder } from "../embedder.js";
import { createRetriever } from "../retriever.js";
import {
  BUDGET_CAPS,
  BudgetExhaustedError,
  MAX_EVAL_DAILY_CAP_USD,
  createBudgetGovernor,
  dayKeyFor,
  isEvalRunId,
  resolveDailyCapMicros,
} from "../budget.governor.js";

function makeRagContext() {
  return {
    repoId: "repo-42",
    repoName: "demo-service",
    repoOwner: "acme",
    repoStructure: "├── src/\n│   └── index.js\n└── package.json",
    manifestFiles: {
      "package.json": JSON.stringify({
        name: "demo-service",
        description: "Demo HTTP service",
        scripts: { start: "node src/index.js", test: "vitest run" },
      }),
    },
    retrievedChunks: [
      {
        chunkId: "c1",
        filePath: "src/index.js",
        startLine: 1,
        endLine: 15,
        content:
          "import express from 'express';\nconst app = express();\napp.get('/health', (_req, res) => res.json({ ok: true }));\napp.listen(process.env.PORT || 3000);",
      },
    ],
    symbolEdges: [],
    changedFiles: [],
    retrieval: {
      strategy: "section-aware-rrf",
      totalChunks: 1,
      totalTokens: 120,
    },
  };
}

function makeFakeRedis(initial = {}) {
  const store = new Map(Object.entries(initial));
  const ttls = new Map();

  return {
    store,
    async get(key) {
      return store.has(key) ? String(store.get(key)) : null;
    },
    async set(key, val, ...args) {
      store.set(key, String(val));
      if (args[0] === "EX") ttls.set(key, Number(args[1]));
      return "OK";
    },
    async exists(key) {
      return store.has(key) ? 1 : 0;
    },
    async ttl(key) {
      return ttls.get(key) ?? -1;
    },
    async del(key) {
      store.delete(key);
      ttls.delete(key);
      return 1;
    },
    async eval(script, _numKeys, ...args) {
      if (script.includes("CIRCUIT_OPEN")) {
        const [totalKey, dayKey, runKey, circuitKey] = args;
        const [worst, hardCap, dailyCap, runCap] = args.slice(4, 8).map(Number);
        if (store.has(circuitKey))
          return ["CIRCUIT_OPEN", ttls.get(circuitKey) ?? 60];
        const total = Number(store.get(totalKey) || 0);
        const daily = Number(store.get(dayKey) || 0);
        const run = Number(store.get(runKey) || 0);
        if (total + worst > hardCap) return ["TOTAL_CAP", total];
        if (daily + worst > dailyCap) return ["DAILY_CAP", daily];
        if (run + worst > runCap) return ["RUN_CAP", run];
        store.set(totalKey, String(total + worst));
        store.set(dayKey, String(daily + worst));
        store.set(runKey, String(run + worst));
        return ["OK", total + worst, daily + worst, run + worst];
      }
      if (script.includes("delta = actual - reserved")) {
        const [totalKey, dayKey, runKey] = args;
        const [reserved, actual] = args.slice(3, 5).map(Number);
        const delta = actual - reserved;
        for (const k of [totalKey, dayKey, runKey]) {
          const updated = Math.max(0, Number(store.get(k) || 0) + delta);
          store.set(k, String(updated));
        }
        return [
          Number(store.get(totalKey) || 0),
          Number(store.get(dayKey) || 0),
          Number(store.get(runKey) || 0),
        ];
      }
      return ["OK", 0, 0, 0];
    },
  };
}

describe("fact-sheet robustness, OpenAI client, eval budget isolation & sidecar", () => {
  const prevEvalCap = process.env.EVAL_DAILY_CAP;
  const prevDryRun = process.env.DRY_RUN;

  afterEach(() => {
    if (prevEvalCap === undefined) delete process.env.EVAL_DAILY_CAP;
    else process.env.EVAL_DAILY_CAP = prevEvalCap;
    if (prevDryRun === undefined) delete process.env.DRY_RUN;
    else process.env.DRY_RUN = prevDryRun;
  });

  it("enforces maxItems/maxLength in local schemas and strips them before strict OpenAI calls", () => {
    expect(
      FACT_SHEET_SCHEMA.schema.properties.features.maxItems,
    ).toBeGreaterThan(0);
    expect(FACT_SHEET_SCHEMA.schema.properties.projectType.maxLength).toBe(20);
    expect(
      FACT_SHEET_SCHEMA.schema.properties.features.items.properties.description
        .maxLength,
    ).toBeGreaterThan(0);
    expect(
      FACT_SHEET_COMPACT_SCHEMA.schema.properties.features.maxItems,
    ).toBeLessThan(FACT_SHEET_SCHEMA.schema.properties.features.maxItems);

    const stripped = stripUnsupportedStrictSchemaKeywords(
      FACT_SHEET_SCHEMA.schema,
    );
    const serialized = JSON.stringify(stripped);
    expect(serialized).not.toContain("maxItems");
    expect(serialized).not.toContain("maxLength");
    expect(stripped.properties.features.type).toBe("array");
    expect(stripped.additionalProperties).toBe(false);
  });

  it("detects status=incomplete, tracks reasoning vs output tokens, and releases budget reservation on SDK error", async () => {
    const reconcileCalls = [];
    const fakeGovernor = {
      reserve: vi.fn(async () => ({
        reservedMicros: 5000,
        dayKey: "budget:day:test",
      })),
      reconcile: vi.fn(async (args) => {
        reconcileCalls.push(args);
      }),
      recordFailure: vi.fn(async () => {}),
      recordSuccess: vi.fn(async () => {}),
    };
    const fakeRedis = makeFakeRedis();

    let capturedBody = null;
    const incompleteClient = createOpenAIClient({
      redisClient: fakeRedis,
      governor: fakeGovernor,
      sdkClient: {
        responses: {
          create: vi.fn(async (body) => {
            capturedBody = body;
            return {
              status: "incomplete",
              incomplete_details: { reason: "max_output_tokens" },
              output_text: '{"projectType":"api",',
              usage: {
                input_tokens: 200,
                input_tokens_details: { cached_tokens: 0 },
                output_tokens: 900,
                output_tokens_details: { reasoning_tokens: 850 },
              },
            };
          }),
        },
      },
    });

    const ragCtx = makeRagContext();
    await expect(
      extractFactSheet(ragCtx, {
        openai: incompleteClient,
        runId: "eval-incomplete-1",
      }),
    ).rejects.toBeInstanceOf(FactSheetExtractionError);

    expect(JSON.stringify(capturedBody.text.format.schema)).not.toContain(
      "maxItems",
    );
    expect(capturedBody.text.format.strict).toBe(true);
    expect(reconcileCalls).toHaveLength(1);
    expect(reconcileCalls[0].actualMicros).toBeGreaterThan(0);

    // Non-retryable 400 error must release 100% of reservation and throw UnrecoverableError
    const badRequestClient = createOpenAIClient({
      redisClient: fakeRedis,
      governor: fakeGovernor,
      sdkClient: {
        responses: {
          create: vi.fn(async () => {
            throw Object.assign(new Error("Invalid schema"), { status: 400 });
          }),
        },
      },
    });

    await expect(
      extractFactSheet(ragCtx, {
        openai: badRequestClient,
        runId: "eval-400-1",
      }),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    expect(reconcileCalls[1].actualMicros).toBe(0);
  });

  it("retries truncated fact-sheet once with compact bounds consuming the repair slot", async () => {
    const ragCtx = makeRagContext();
    const calls = [];
    const openai = {
      chat: vi.fn(async (opts) => {
        calls.push(opts);
        if (calls.length === 1) {
          return {
            text: '{"projectType":"api",',
            status: "incomplete",
            incompleteReason: "max_output_tokens",
            costUsd: 0.0004,
            usage: {
              inputTokens: 100,
              cachedInputTokens: 0,
              outputTokens: 500,
              reasoningTokens: 480,
            },
          };
        }
        if (opts.callerLabel?.startsWith("fact-sheet") && calls.length === 2) {
          return {
            text: JSON.stringify({
              projectType: "api",
              taglineSeed: "Demo HTTP service",
              architectureSummary: "Express API backed by Node.js.",
              stack: [
                {
                  name: "Express",
                  role: "Backend",
                  evidence: "package.json:1",
                },
              ],
              entryPoints: [
                {
                  command: "npm run start",
                  scriptKey: "start",
                  evidence: "package.json:1",
                },
              ],
              envVars: [],
              apiRoutes: [
                {
                  method: "GET",
                  path: "/health",
                  description: "Health check",
                  evidence: "src/index.js:3",
                },
              ],
              features: [
                {
                  description: "Serves a health endpoint",
                  evidence: "src/index.js:3",
                },
              ],
              mermaidNodes: [],
              mermaidEdges: [],
              hasLicense: false,
              licenseType: null,
              hasTests: true,
              testRunner: "vitest",
              hasCI: false,
              ciWorkflowFile: null,
            }),
            status: "completed",
            incompleteReason: null,
            costUsd: 0.0003,
            usage: {
              inputTokens: 100,
              cachedInputTokens: 0,
              outputTokens: 200,
              reasoningTokens: 50,
            },
          };
        }
        return {
          text: JSON.stringify({
            tagline: "Demo HTTP service",
            overview: "Lightweight Express API.",
            features: [{ index: 0, text: "Exposes a health endpoint" }],
            howItWorks: "",
          }),
          status: "completed",
          incompleteReason: null,
          costUsd: 0.0002,
          usage: {
            inputTokens: 100,
            cachedInputTokens: 0,
            outputTokens: 80,
            reasoningTokens: 0,
          },
        };
      }),
    };

    const res = await runRagPipeline({
      mode: "full",
      ragContext: ragCtx,
      repoTreePaths: ["src/index.js", "package.json"],
      runId: "eval-compact-retry",
      openai,
    });

    expect(res.degraded).toBe(false);
    expect(res.repaired).toBe(false);
    expect(res.callsMade).toBe(3); // initial + 1 compact retry + prose-slots (no extra repair)
    expect(calls[1].callerLabel).toBe("fact-sheet-compact");
    expect(
      calls[1].responseFormat?.schema?.properties?.features?.maxItems,
    ).toBeLessThan(
      calls[0].responseFormat?.schema?.properties?.features?.maxItems,
    );
    expect(res.readme).not.toContain("src/index.js:3");
    expect(res.evidenceSidecar?.features?.[0]?.evidence).toBe("src/index.js:3");
  });

  it("degrades cleanly to deterministic-only README on double failure without throwing", async () => {
    const ragCtx = makeRagContext();
    const callers = [];
    const openai = {
      chat: vi.fn(async ({ callerLabel }) => {
        callers.push(callerLabel);
        return {
          text: "{invalid-json",
          status: "incomplete",
          incompleteReason: "max_output_tokens",
          costUsd: 0.0002,
        };
      }),
    };

    const res = await runRagPipeline({
      mode: "full",
      ragContext: ragCtx,
      repoTreePaths: ["src/index.js", "package.json"],
      runId: "prod-double-fail",
      openai,
    });

    expect(res.degraded).toBe(true);
    expect(res.callsMade).toBe(2);
    expect(callers).toEqual(["fact-sheet", "fact-sheet-compact"]);
    expect(res.readme).toContain("# demo-service");
    expect(res.readme).not.toContain("{{PROSE:");
    expect(res.evidenceSidecar).toBeTruthy();

    // Standalone FactSheetExtractionError is a BullMQ UnrecoverableError (prevents job retry on parse failures)
    const err = new FactSheetExtractionError("bad parse");
    expect(err).toBeInstanceOf(UnrecoverableError);
  });

  it("verifyAndRepair skips LLM calls when allowRepair=false and keeps sidecar aligned after deleting ungrounded bullets", async () => {
    const onBeforeRepairCall = vi.fn();
    const res = await verifyAndRepair({
      readme: [
        "# demo",
        "",
        "## Overview",
        "",
        "Demo app.",
        "",
        "## Features",
        "",
        "- First missing citation",
        "- Second grounded feature",
        "",
        "Inspect `src/missing.js`.",
      ].join("\n"),
      gateContext: {
        repoTreePaths: ["src/index.js", "package.json"],
        repoStructure: "├── src/\n└── package.json",
        ragContext: makeRagContext(),
        evidenceSidecar: {
          features: [
            { description: "First", evidence: "src/index.js" },
            { description: "Second", evidence: "src/index.js:3" },
          ],
        },
        disallowInlineLineRefs: true,
      },
      allowRepair: false,
      runId: "r-norepair",
      repoId: "repo-42",
      openai: { chat: vi.fn() },
      onBeforeRepairCall,
    });

    expect(res.repaired).toBe(false);
    expect(onBeforeRepairCall).not.toHaveBeenCalled();
    expect(res.report.passed).toBe(true);
    expect(res.readme).not.toContain("First missing citation");
    expect(res.readme).toContain("Second grounded feature");
    expect(res.evidenceSidecar.features).toHaveLength(1);
    expect(res.evidenceSidecar.features[0].evidence).toBe("src/index.js:3");
  });

  it("runRagPipeline degrades cleanly when post-repair verification fails without throwing out of worker", async () => {
    const ragCtx = makeRagContext();
    const openai = {
      chat: vi.fn(async ({ callerLabel }) => {
        if (callerLabel === "fact-sheet") {
          return {
            text: JSON.stringify({
              projectType: "api",
              stack: [
                {
                  name: "Express",
                  role: "Backend",
                  evidence: "package.json:1",
                },
              ],
              entryPoints: [
                {
                  command: "npm run start",
                  scriptKey: "start",
                  evidence: "package.json:1",
                },
              ],
              envVars: [],
              apiRoutes: [],
              features: [
                {
                  description: "Serves HTTP traffic",
                  evidence: "src/index.js",
                },
              ], // missing :line
              mermaidNodes: [],
              mermaidEdges: [],
              hasLicense: false,
              licenseType: null,
              hasTests: true,
              testRunner: "vitest",
              hasCI: false,
              ciWorkflowFile: null,
            }),
            costUsd: 0.0003,
            status: "completed",
          };
        }
        if (callerLabel === "prose-slots") {
          return {
            text: JSON.stringify({
              tagline: "Demo service",
              overview: "Runs on port 3000.",
              features: [{ index: 0, text: "Serves HTTP traffic" }],
              howItWorks: "",
            }),
            costUsd: 0.0001,
            status: "completed",
          };
        }
        // Repair hallucinates bad structural content so verification fails post-repair
        return {
          text: JSON.stringify({
            fixes: [{ target: "# demo-service", replacement: "no-heading" }],
          }),
          costUsd: 0.0001,
          status: "completed",
        };
      }),
    };

    const res = await runRagPipeline({
      mode: "full",
      ragContext: ragCtx,
      repoTreePaths: ["src/index.js", "package.json"],
      runId: "prod-repair-fallback",
      openai,
    });

    expect(res.degraded).toBe(true);
    expect(res.readme).toContain("# demo-service");
  });

  it("scopes EVAL_DAILY_CAP=0.30 strictly to eval runs while production enforces $0.20/day", async () => {
    process.env.EVAL_DAILY_CAP = "0.30";
    expect(isEvalRunId("eval-rag-1-r1")).toBe(true);
    expect(isEvalRunId("prod-webhook-1")).toBe(false);
    expect(resolveDailyCapMicros("eval-rag-1-r1")).toBe(300_000);
    expect(resolveDailyCapMicros("prod-webhook-1")).toBe(
      Math.round(BUDGET_CAPS.dailyCapUsd * 1_000_000),
    );

    // Clamps above MAX_EVAL_DAILY_CAP_USD ($0.30)
    process.env.EVAL_DAILY_CAP = "0.99";
    expect(resolveDailyCapMicros("eval-rag-1-r1")).toBe(
      Math.round(MAX_EVAL_DAILY_CAP_USD * 1_000_000),
    );

    process.env.EVAL_DAILY_CAP = "0.30";
    const fakeRedis = makeFakeRedis({
      [dayKeyFor()]: "210000", // $0.21 spent today (> $0.20 prod cap, < $0.30 eval cap)
      "budget:total": "210000",
    });
    const gov = createBudgetGovernor(fakeRedis);

    await expect(
      gov.reserve({
        runId: "prod-webhook-job-1",
        repoId: "1",
        worstCaseMicros: 5000,
      }),
    ).rejects.toBeInstanceOf(BudgetExhaustedError);

    const ok = await gov.reserve({
      runId: "eval-rag-1-r1",
      repoId: "1",
      worstCaseMicros: 5000,
    });
    expect(ok.reservedMicros).toBe(5000);

    const evalSummary = await gov.getSpendSummary({ evalMode: true });
    const prodSummary = await gov.getSpendSummary({ evalMode: false });
    expect(evalSummary.dailyCapUsd).toBe(0.3);
    expect(prodSummary.dailyCapUsd).toBe(0.2);
  });

  it("persists real embeddings to diskCachePath and skips disk writes when DRY_RUN=true", async () => {
    const tmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "pushdoc-embed-cache-"),
    );
    const diskCachePath = path.join(tmpDir, "embeddings.json");

    try {
      const openaiLive = {
        embed: vi.fn(async ({ texts }) => ({
          vectors: texts.map(() =>
            Float32Array.from({ length: 768 }, (_, i) =>
              i === 0 ? 0.5 : 0.01,
            ),
          ),
          usage: { totalTokens: 12 },
          costUsd: 0.00001,
        })),
      };
      const chunks = [
        { chunkId: "repo:src/app.js:0", content: "export const app = 1;" },
      ];

      const e1 = createEmbedder({
        openai: openaiLive,
        redisClient: null,
        diskCachePath,
      });
      const first = await e1.embedChunks(chunks, {
        repoId: "repo",
        runId: "eval-1",
      });
      expect(first[0]).toBeInstanceOf(Float32Array);
      expect(first[0][0]).toBeCloseTo(0.5);
      expect(openaiLive.embed).toHaveBeenCalledTimes(1);
      expect(fs.existsSync(diskCachePath)).toBe(true);

      // Fresh embedder instance with diskCachePath hits disk without calling OpenAI
      const openaiSecond = { embed: vi.fn() };
      const e2 = createEmbedder({
        openai: openaiSecond,
        redisClient: null,
        diskCachePath,
      });
      const second = await e2.embedChunks(chunks, {
        repoId: "repo",
        runId: "eval-2",
      });
      expect(openaiSecond.embed).not.toHaveBeenCalled();
      expect(second[0][0]).toBeCloseTo(0.5);

      // DRY_RUN=true must never pollute an unused diskCachePath with zero vectors
      const dryCachePath = path.join(tmpDir, "dry-embeddings.json");
      process.env.DRY_RUN = "true";
      const openaiDry = {
        embed: vi.fn(async ({ texts }) => ({
          vectors: texts.map(() => new Float32Array(768)),
          usage: { totalTokens: 0 },
          costUsd: 0,
        })),
      };
      const eDry = createEmbedder({
        openai: openaiDry,
        redisClient: null,
        diskCachePath: dryCachePath,
      });
      const dryVecs = await eDry.embedChunks(chunks, {
        repoId: "repo",
        runId: "eval-dry",
      });
      expect(dryVecs[0]).toBeInstanceOf(Float32Array);
      expect(fs.existsSync(dryCachePath)).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("passes Float32Array query vectors from embedQuery to qdrant.vectorSearch", async () => {
    const queryVector = Float32Array.from({ length: 768 }, (_, i) =>
      i === 0 ? 1 : 0,
    );
    const vectorSearch = vi.fn(async () => [
      {
        chunkId: "1:src/server.js:0",
        filePath: "src/server.js",
        score: 0.91,
        content: "app.listen(3000)",
      },
    ]);
    const retriever = createRetriever({
      embedder: { embedQuery: vi.fn(async () => queryVector) },
      qdrant: { vectorSearch },
      searchBm25: vi.fn(async () => []),
      getOneHopNeighbors: vi.fn(async () => ({
        consumers: [],
        dependencies: [],
        allNeighbors: [],
      })),
      ChunkModel: {
        find: vi.fn(() => ({
          sort: () => ({
            lean: async () => [],
          }),
        })),
      },
      EdgeModel: {},
    });

    const result = await retriever.retrieveHybrid({
      repoId: "1",
      queryText: "http server entrypoint",
      changedFilePaths: [],
    });

    expect(vectorSearch).toHaveBeenCalledTimes(1);
    expect(vectorSearch.mock.calls[0][1]).toEqual(Array.from(queryVector));
    expect(result.semanticHits).toHaveLength(1);
    expect(result.fusedRanking[0].chunkId).toBe("1:src/server.js:0");
  });

  it("prunes orphaned TOC #features anchor when stripping empty Features section (bottle fix)", () => {
    const readmeWithEmptyFeatures = [
      `# bottle`,
      ``,
      `Fast Python micro-framework for building lightweight WSGI web services and routing.`,
      ``,
      `## Table of Contents`,
      ``,
      `- [Overview](#overview)`,
      `- [Installation](#installation)`,
      `- [Features](#features)`,
      `- [Architecture](#architecture)`,
      ``,
      `## Overview`,
      ``,
      `Single-file WSGI web framework with routing, templates, and server adapters.`,
      ``,
      `## Installation`,
      ``,
      "```bash\npip install bottle\npython -m bottle\n```",
      ``,
      `## Features`,
      ``,
      `- Hallucinated Redis worker queue (\`worker/queue.py:99\`)`,
      ``,
      `## Architecture`,
      ``,
      '```mermaid\nflowchart LR\n  req["HTTP Request"] --> app["Bottle WSGI"]\n```',
    ].join("\n");

    const cleaned = stripRemainingItemFailures(readmeWithEmptyFeatures, [
      {
        gate: "paths",
        severity: "item",
        issues: [{ target: "worker/queue.py:99", message: "Unknown file" }],
      },
    ]);

    expect(cleaned).not.toContain("## Features");
    expect(cleaned).not.toContain("(#features)");
    const quality = runQualityChecks(cleaned, { projectType: "api" });
    expect(quality.passed).toBe(true);
    expect(quality.issues).toEqual([]);
  });
});
