import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  runEvalSuite,
  evaluateRepository,
  estimateSuiteCost,
} from "../harness.js";
import { classifyRepoSizeByTokens } from "../repos.config.js";
import {
  formatEvalMarkdownReport,
  computePairwiseWinTieLoss,
} from "../reporter.js";
import {
  buildIndependentJudgeEvidence,
  extractClaimsForJudge,
  judgeReadmeFaithfulness,
  sampleReadmeSentences,
} from "../judge.js";

describe("eval harness, judge & reporter", () => {
  it("evaluates all 5 configured repos across 4 arms in fixture mode with 0 invalid gate errors and vector retriever attribution", async () => {
    const { results, markdown } = await runEvalSuite({
      mode: "all",
      reps: 1,
      useFixture: true,
    });

    const ragVectorResults = results.filter((r) => r.mode === "rag-vector");
    const ragBm25Results = results.filter((r) => r.mode === "rag-bm25");
    const renderLegacyResults = results.filter(
      (r) => r.mode === "render-legacy-ctx",
    );
    const legacyResults = results.filter((r) => r.mode === "legacy");

    expect(ragVectorResults).toHaveLength(5);
    expect(ragBm25Results).toHaveLength(5);
    expect(renderLegacyResults).toHaveLength(5);
    expect(legacyResults).toHaveLength(5);

    for (const r of [...ragVectorResults, ...ragBm25Results]) {
      expect(r.passedAllGates).toBe(true);
      expect(r.metrics.invalidPaths).toBe(0);
      expect(r.metrics.invalidCommands).toBe(0);
      expect(r.metrics.ungroundedEnvVars).toBe(0);
      expect(r.retrieverContributions).toBeTruthy();
    }
    expect(
      ragVectorResults.some(
        (r) => (r.retrieverContributions?.vector?.chunks || 0) > 0,
      ),
    ).toBe(true);

    expect(markdown).toContain(
      "## Pairwise Per-Repo Win / Tie / Loss (n=5 distinct repos",
    );
    expect(markdown).toContain(
      "## Evaluated Repositories (n=5 distinct repos)",
    );
    expect(markdown).toContain("## Retriever Contributions to Final Context");
    expect(markdown).toContain("## Spend Ledger");
  });

  it("extracts >= 15 atomic claims across prose, bullets, commands, and tables and excludes Mermaid legend aliases", () => {
    const readme = [
      "# Sample Repo",
      "",
      "Handles webhook intake cleanly. Queues background indexing jobs reliably.",
      "",
      "- [Configuration](#configuration)",
      "- `apps_worker` — `apps/worker`",
      "- Verifies HMAC SHA-256 webhook signatures on raw JSON payloads (`server/src/index.js:43`)",
      "- Enqueues indexing jobs onto BullMQ when new repositories are connected (`server/src/jobs/ingest.queue.js:12`)",
      "- Redacts secret keys before chunk embedding and before committing (`server/src/rag/secret.scanner.js:88`)",
      "- Enforces an atomic $1.00 Redis spend governor ceiling (`server/src/rag/budget.governor.js:18`)",
      "- Extracts JavaScript import edges across modules (`server/src/rag/symbol.graph.js:109`)",
      "",
      "## Tech Stack",
      "",
      "| Layer | Technologies |",
      "| --- | --- |",
      "| Backend | ![Express](https://img.shields.io/badge/Express-000000) |",
      "| Queue | ![BullMQ](https://img.shields.io/badge/BullMQ-red) |",
      "| Cache | ![Redis](https://img.shields.io/badge/Redis-DC382D) |",
      "",
      "## Configuration",
      "",
      "| Variable | Default | Description |",
      "| --- | --- | --- |",
      "| `PORT` | `3000` | HTTP listen port |",
      "| `QDRANT_URL` | `http://localhost:6333` | Qdrant endpoint |",
      "| `REDIS_URL` | — | Redis connection string |",
      "",
      "## API Reference",
      "",
      "| Method | Path | Description |",
      "| --- | --- | --- |",
      "| `POST` | `/api/github/webhookhandler` | Receives signed push events |",
      "| `GET` | `/health` | Returns service health JSON |",
      "",
      "## Installation",
      "",
      "```bash",
      "pnpm --filter server start",
      "pnpm --filter server worker:ingest",
      "```",
    ].join("\n");

    const claims = extractClaimsForJudge(readme, 15, 24);
    expect(claims.length).toBeGreaterThanOrEqual(15);
    expect(claims.some((c) => c.includes("apps_worker"))).toBe(false);
    expect(claims.some((c) => c.includes("#configuration"))).toBe(false);
    expect(claims.some((c) => c.includes("Backend"))).toBe(true);
    expect(claims.some((c) => c.includes("POST"))).toBe(true);

    const legacyAlias = sampleReadmeSentences(readme, 20);
    expect(legacyAlias.length).toBeGreaterThanOrEqual(15);
  });

  it("builds a shared arm-independent line-numbered 30K evidence bundle and computes contradicted-only hallucination vs unverifiable rates", async () => {
    const ev = buildIndependentJudgeEvidence({
      repoStructure:
        "├── package.json\n├── src/index.js\n└── src/routes/api.js",
      repoFiles: [
        {
          path: "package.json",
          content:
            '{\n  "name": "demo",\n  "scripts": {\n    "dev": "node src/index.js"\n  }\n}',
        },
        { path: "src/index.js", content: "import './routes/api.js';" },
        { path: "src/routes/api.js", content: "export const route = '/v1';" },
      ],
      readmes: [
        "Arm A cites `src/routes/api.js:1`.",
        "Arm B mentions `package.json:4`.",
      ],
    });

    expect(ev.includedFiles).toEqual([
      "package.json",
      "src/index.js",
      "src/routes/api.js",
    ]);
    expect(ev.evidenceText).toContain('4:     "dev": "node src/index.js"');
    expect(ev.tokensUsed).toBeLessThanOrEqual(30_000);

    let capturedCall = null;
    const judgeRes = await judgeReadmeFaithfulness({
      readme:
        "# demo\n\n## Overview\n\nProvides an API server for requests and webhooks cleanly across endpoints.",
      evidenceText: ev.evidenceText,
      repoId: "repo-1",
      runId: "r-judge",
      openai: {
        async chat(opts) {
          capturedCall = opts;
          return {
            text: JSON.stringify({
              judgments: [
                {
                  index: 0,
                  verdict: "supported",
                  reason: "Confirmed by src/routes/api.js",
                },
                {
                  index: 1,
                  verdict: "unverifiable",
                  reason: "High-level intent not stated",
                },
                { index: 2, verdict: "contradicted", reason: "Wrong flag" },
                { index: 3, verdict: "supported", reason: "Confirmed" },
              ],
            }),
            costUsd: 0.001,
          };
        },
      },
    });

    expect(capturedCall.instructions).toContain("[Repository Evidence]");
    expect(capturedCall.input).toContain("[Claims to verify");
    expect(capturedCall.promptCacheKey).toBe("eval-judge-repo-1");
    expect(judgeRes.supportedCount).toBe(2);
    expect(judgeRes.contradictedCount).toBe(1);
    expect(judgeRes.unverifiableCount).toBe(1);
    expect(judgeRes.hallucinationRate).toBe(0.25); // contradicted only (1/4)
    expect(judgeRes.unverifiableRate).toBe(0.25); // reported separately
  });

  it("fails integrity check when a live non-fixture run returns $0 without --no-cache", async () => {
    const prevFixture = process.env.FIXTURE_MODE;
    const prevDry = process.env.DRY_RUN;
    delete process.env.FIXTURE_MODE;
    delete process.env.DRY_RUN;

    try {
      await expect(
        evaluateRepository(
          {
            repoId: "test-zero",
            repoOwner: "o",
            repoName: "demo",
            size: "small",
            projectType: "library",
            files: [
              {
                path: "package.json",
                language: "json",
                content: '{"name":"demo"}',
              },
            ],
          },
          {
            arms: ["legacy"],
            reps: 1,
            useFixture: false,
            skipJudge: true,
            noCache: false,
            saveReadmes: false,
            openai: {
              chat: async () => ({
                text: "# demo\n\n## Overview\nCached $0 result.\n\n## Usage\nRun node.",
                costUsd: 0,
                cachedResponse: true,
              }),
            },
          },
        ),
      ).rejects.toThrow(/\$0\.00.*--no-cache/i);
    } finally {
      if (prevFixture !== undefined) process.env.FIXTURE_MODE = prevFixture;
      if (prevDry !== undefined) process.env.DRY_RUN = prevDry;
    }
  });

  it("aborts DRY_RUN pre-flight when estimate exceeds $0.15", async () => {
    const hugeContent = Array.from(
      { length: 400 },
      (_, i) => `export const line${i} = "${"x".repeat(180)}";`,
    ).join("\n");
    const bigRepos = Array.from({ length: 6 }, (_, idx) => ({
      repoId: `big-${idx}`,
      repoOwner: "o",
      repoName: `big-${idx}`,
      size: "large",
      projectType: "api",
      tokenCount: 25_000,
      files: [
        { path: "package.json", language: "json", content: '{"name":"big"}' },
        { path: `src/index.js`, language: "javascript", content: hugeContent },
      ],
    }));

    const est = await estimateSuiteCost({ repos: bigRepos, reps: 10 });
    expect(est.expectedUsd).toBeGreaterThan(0.15);

    const prevFixture = process.env.FIXTURE_MODE;
    delete process.env.FIXTURE_MODE;
    try {
      await expect(
        runEvalSuite({
          repos: bigRepos,
          mode: "all",
          reps: 10,
          useFixture: false,
          dryRun: true,
        }),
      ).rejects.toThrow(/DRY_RUN pre-flight aborted/);
    } finally {
      if (prevFixture !== undefined) process.env.FIXTURE_MODE = prevFixture;
    }
  });

  it("computes per-repo pairwise win/tie/loss, 20K vs 40K comparison, and drops pooled mean headline", () => {
    const results = [
      {
        repoId: "1",
        repoName: "demo",
        size: "medium",
        mode: "rag-vector",
        contextBudget: 20_000,
        retrieverContributions: {
          vector: { chunks: 4, tokens: 600 },
          bm25: { chunks: 3, tokens: 400 },
          exact: { chunks: 2, tokens: 200 },
          graph: { chunks: 1, tokens: 100 },
        },
        passedVerificationGates: true,
        passedRubric: true,
        passedTemplateChecks: true,
        passedAllGates: true,
        costUsd: 0.001,
        metrics: {
          invalidPaths: 0,
          invalidCommands: 0,
          ungroundedEnvVars: 0,
          rubricIssues: 0,
          qualityIssues: 0,
          claimsCount: 15,
          contradictedCount: 0,
          unverifiableCount: 1,
          hallucinationRate: 0.0,
          unverifiableRate: 0.0667,
          readmeTokens: 400,
        },
      },
      {
        repoId: "1",
        repoName: "demo",
        size: "medium",
        mode: "rag-vector-40k",
        contextBudget: 40_000,
        retrieverContributions: {
          vector: { chunks: 8, tokens: 1200 },
          bm25: { chunks: 4, tokens: 500 },
          exact: { chunks: 2, tokens: 200 },
          graph: { chunks: 2, tokens: 200 },
        },
        passedVerificationGates: true,
        passedRubric: true,
        passedTemplateChecks: true,
        passedAllGates: true,
        costUsd: 0.0015,
        metrics: {
          invalidPaths: 0,
          invalidCommands: 0,
          ungroundedEnvVars: 0,
          rubricIssues: 0,
          qualityIssues: 0,
          claimsCount: 15,
          contradictedCount: 0,
          unverifiableCount: 0,
          hallucinationRate: 0.0,
          unverifiableRate: 0.0,
          readmeTokens: 420,
        },
      },
      {
        repoId: "1",
        repoName: "demo",
        size: "medium",
        mode: "rag-bm25",
        contextBudget: 20_000,
        passedVerificationGates: true,
        passedRubric: true,
        passedTemplateChecks: true,
        passedAllGates: true,
        costUsd: 0.001,
        metrics: {
          invalidPaths: 0,
          invalidCommands: 0,
          ungroundedEnvVars: 0,
          rubricIssues: 0,
          qualityIssues: 0,
          claimsCount: 15,
          contradictedCount: 1,
          unverifiableCount: 1,
          hallucinationRate: 0.1,
          unverifiableRate: 0.0667,
          readmeTokens: 410,
        },
      },
      {
        repoId: "1",
        repoName: "demo",
        size: "medium",
        mode: "render-legacy-ctx",
        passedVerificationGates: true,
        passedRubric: true,
        passedTemplateChecks: false,
        passedAllGates: true,
        costUsd: 0.001,
        metrics: {
          invalidPaths: 0,
          invalidCommands: 0,
          ungroundedEnvVars: 0,
          rubricIssues: 0,
          qualityIssues: 1,
          claimsCount: 16,
          contradictedCount: 3,
          unverifiableCount: 1,
          hallucinationRate: 0.2,
          unverifiableRate: 0.0625,
          readmeTokens: 390,
        },
      },
      {
        repoId: "1",
        repoName: "demo",
        size: "medium",
        mode: "legacy",
        passedVerificationGates: false,
        passedRubric: true,
        passedTemplateChecks: false,
        passedAllGates: false,
        costUsd: 0.001,
        metrics: {
          invalidPaths: 0,
          invalidCommands: 1,
          ungroundedEnvVars: 0,
          rubricIssues: 0,
          qualityIssues: 1,
          claimsCount: 15,
          contradictedCount: 4,
          unverifiableCount: 1,
          hallucinationRate: 0.3,
          unverifiableRate: 0.0667,
          readmeTokens: 450,
        },
      },
    ];

    const wtl = computePairwiseWinTieLoss(results, "rag-vector", "legacy");
    expect(wtl.distinctRepos).toBe(1);
    expect(wtl.wins).toBe(1);
    expect(wtl.ties).toBe(0);
    expect(wtl.losses).toBe(0);

    const md = formatEvalMarkdownReport({
      repos: [
        {
          repoId: "1",
          repoName: "demo",
          size: "medium",
          projectType: "library",
          source: "https://github.com/o/demo",
          commitSha: "abcdef123456",
          fileCount: 5,
          tokenCount: 45_000,
        },
      ],
      reps: 2,
      noCache: true,
      results,
      spendSummary: {
        totalUsd: 0.004,
        todayUsd: 0.004,
        hardCapUsd: 1.0,
        dailyCapUsd: 0.3,
        circuitOpen: false,
      },
    });

    expect(md).toContain("https://github.com/o/demo");
    expect(md).toContain(
      "## Pairwise Per-Repo Win / Tie / Loss (n=1 distinct repos",
    );
    expect(md).toContain(
      "## Context Budget Experiment: 20K vs 40K (rag-vector, n=1 distinct >20K repos)",
    );
    expect(md).toContain(
      "## Operational Summary & Real Cost (n=1 distinct repos; no pooled hallucination headline)",
    );
    expect(md).not.toContain("Hallucination rate mean (min–max)");
    expect(md).toContain("V:4 B:3 E:2 G:1");
  });

  it("classifies repo sizes by measured tokens, runs 20K/40K budgetExperiment on >20K repos, and skips saved tuples on --resume", async () => {
    expect(classifyRepoSizeByTokens(12_000)).toBe("small");
    expect(classifyRepoSizeByTokens(49_141)).toBe("medium");
    expect(classifyRepoSizeByTokens(107_418)).toBe("medium");
    expect(classifyRepoSizeByTokens(233_962)).toBe("large");

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pushdoc-resume-"));
    const outMd = path.join(tmpDir, "ab-report.md");
    const sampleRepo = {
      repoId: "r-resume",
      repoOwner: "o",
      repoName: "demo",
      size: "small",
      projectType: "library",
      tokenCount: 500,
      files: [
        {
          path: "package.json",
          language: "json",
          content: '{"name":"demo","scripts":{"test":"node index.js"}}',
        },
        {
          path: "index.js",
          language: "javascript",
          content: "export const x = 1;",
        },
      ],
    };

    try {
      await runEvalSuite({
        repos: [sampleRepo],
        mode: "all",
        repoReps: "demo:1",
        useFixture: true,
        outPath: outMd,
      });

      const jsonFirst = JSON.parse(
        fs.readFileSync(outMd.replace(/\.md$/, ".json"), "utf8"),
      );
      expect(jsonFirst.results).toHaveLength(4);

      const resumed = await runEvalSuite({
        repos: [sampleRepo],
        mode: "all",
        repoReps: "demo:1-2",
        useFixture: true,
        resume: true,
        outPath: outMd,
      });
      // Only rep 2 (4 arms) added on top of saved rep 1 (4 arms) => total 8, zero duplicates
      expect(resumed.results).toHaveLength(8);
      expect(resumed.dryRunEstimate.pendingRuns).toBe(4);
      expect(resumed.results.filter((r) => r.rep === 1)).toHaveLength(4);
      expect(resumed.results.filter((r) => r.rep === 2)).toHaveLength(4);

      // Verify budgetExperiment adds rag-vector-40k on repos >20K tokens
      const largeFiles = Array.from({ length: 28 }, (_, idx) => ({
        path: `src/mod${idx}.js`,
        language: "javascript",
        content:
          `export function fn${idx}(x) { return "${"abcde".repeat(120)}" + x; }\n`.repeat(
            6,
          ),
      }));
      const largeRepo = {
        repoId: "r-25k",
        repoOwner: "o",
        repoName: "large-demo",
        size: "medium",
        projectType: "library",
        tokenCount: 25_000,
        files: [
          {
            path: "package.json",
            language: "json",
            content:
              '{"name":"large-demo","main":"src/mod0.js","scripts":{"test":"vitest run"}}',
          },
          ...largeFiles,
        ],
      };
      const exp = await runEvalSuite({
        repos: [largeRepo],
        mode: "rag-vector",
        reps: 1,
        contextBudget: 20_000,
        budgetExperiment: true,
        useFixture: true,
      });
      expect(exp.results.map((r) => r.mode)).toEqual([
        "rag-vector",
        "rag-vector-40k",
      ]);
      expect(exp.results[0].contextBudget).toBe(20_000);
      expect(exp.results[1].contextBudget).toBe(40_000);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
