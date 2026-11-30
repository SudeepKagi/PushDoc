import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { EVAL_REPOS, loadRealEvalRepos } from "./repos.config.js";
import { chunkFile, INGEST_CAPS } from "../rag/chunker.js";
import { BM25Index } from "../rag/bm25.js";
import { createEmbedder } from "../rag/embedder.js";
import { extractImports } from "../rag/symbol.graph.js";
import { createRetriever, MANIFEST_FILE_RE } from "../rag/retriever.js";
import {
  createContextBuilder,
  MAX_RAG_CONTEXT_TOKENS,
} from "../rag/context.builder.js";
import { runRagPipeline } from "../rag/pipeline.js";
import {
  runQualityChecks,
  runRubricChecks,
  runVerificationGates,
} from "../rag/gates.js";
import { buildEvidenceSidecar } from "../rag/renderer.js";
import {
  computeCostMicros,
  EMBED_DIMENSIONS,
  estimateTokens,
  openaiClient as defaultOpenAI,
  OPENAI_MODELS,
} from "../rag/openai.client.js";
import {
  budgetGovernor as defaultGovernor,
  MICRO_PER_USD,
} from "../rag/budget.governor.js";
import {
  buildIndependentJudgeEvidence,
  extractClaimsForJudge,
  judgeReadmeFaithfulness,
} from "./judge.js";
import { formatEvalMarkdownReport } from "./reporter.js";
import { buildFullReadmePrompt } from "../llm/prompts/full.generate.prompt.js";
import { formatCommitDiff } from "../utils/text.format.js";
import { selectImportantFiles } from "../utils/scan.filters.js";
import { FACT_SHEET_INSTRUCTIONS } from "../rag/fact.sheet.js";
import { PROSE_SLOTS_INSTRUCTIONS } from "../rag/prose.slots.js";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_FIXTURES_DIR = path.resolve(
  MODULE_DIR,
  "../../evals/fixtures/repos",
);
const RESULTS_DIR = path.resolve(MODULE_DIR, "../../../evals/results");
const DIAGNOSTICS_DIR = path.join(RESULTS_DIR, "diagnostics");
const READMES_DIR = path.join(RESULTS_DIR, "readmes");
export const EVAL_EMBED_CACHE_PATH = path.resolve(
  RESULTS_DIR,
  "../.cache/embeddings.json",
);

const MAX_LIVE_EVAL_USD = 0.15;
const EVAL_CONTEXT_MAX_TOKENS = MAX_RAG_CONTEXT_TOKENS; // 20_000 default
const EVAL_JUDGE_EVIDENCE_TOKENS = 30_000;
const VALID_ARMS = new Set([
  "rag-vector",
  "rag-vector-40k",
  "rag-bm25",
  "render-legacy-ctx",
  "legacy",
]);
const ALL_ARMS = ["rag-vector", "rag-bm25", "render-legacy-ctx", "legacy"];

function normalizeArmName(raw) {
  const s = String(raw || "").trim();
  if (s === "rag") return "rag-bm25";
  return s;
}

export function parseRepoRepsSpec(spec) {
  if (!spec || typeof spec !== "string") return null;
  const map = new Map();
  // Format: polka:2-3,bottle:1-3,koa:1-3,PushDoc:1-3
  for (const part of spec.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0) continue;
    const repoKey = trimmed.slice(0, colonIdx).trim();
    const rangeSpec = trimmed.slice(colonIdx + 1).trim();
    const reps = new Set();
    for (const seg of rangeSpec.split("+")) {
      const m = seg.trim().match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) {
        const start = Math.max(1, Number(m[1]));
        const end = Math.max(start, Number(m[2]));
        for (let r = start; r <= end; r++) reps.add(r);
      } else {
        const n = Number(seg.trim());
        if (Number.isInteger(n) && n >= 1) reps.add(n);
      }
    }
    if (reps.size > 0) {
      map.set(
        repoKey,
        [...reps].sort((a, b) => a - b),
      );
    }
  }
  return map.size > 0 ? map : null;
}

function getTargetRepsForRepo(repo, defaultReps, repoRepsMap) {
  if (repoRepsMap instanceof Map) {
    const custom =
      repoRepsMap.get(repo.repoName) || repoRepsMap.get(String(repo.repoId));
    if (custom?.length) return custom;
  }
  return Array.from({ length: defaultReps }, (_, i) => i + 1);
}

export function resolveArms(mode = "all") {
  if (mode === "all") return [...ALL_ARMS];
  if (mode === "both") return ["rag-bm25", "legacy"];
  if (mode.includes(",")) {
    return mode
      .split(",")
      .map(normalizeArmName)
      .filter((s) => VALID_ARMS.has(s));
  }
  const single = normalizeArmName(mode);
  return VALID_ARMS.has(single) ? [single] : [...ALL_ARMS];
}

function buildDirectoryTree(paths, maxLines = 400) {
  return [...paths]
    .sort()
    .slice(0, maxLines)
    .map((p) => `├── ${p}`)
    .join("\n");
}

function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

function createFixtureHashVectors(texts, dims = EMBED_DIMENSIONS) {
  return texts.map((text) => {
    const vec = new Float32Array(dims);
    const words =
      String(text || "")
        .toLowerCase()
        .match(/[a-z0-9_]{3,}/g) || [];
    for (const w of words) {
      const h = createHash("sha256").update(w).digest();
      const idx = ((h[0] << 8) | h[1]) % dims;
      vec[idx] += 1;
    }
    let norm = 0;
    for (let i = 0; i < dims; i++) norm += vec[i] * vec[i];
    const inv = norm > 0 ? 1 / Math.sqrt(norm) : 0;
    if (inv > 0) {
      for (let i = 0; i < dims; i++) vec[i] *= inv;
    }
    return vec;
  });
}

async function createInMemoryModels(
  repo,
  {
    enableVector = false,
    openai = defaultOpenAI,
    diskCachePath = EVAL_EMBED_CACHE_PATH,
    embedRunId = null,
    useFixture = false,
  } = {},
) {
  const repoId = String(repo.repoId);
  const repoFileSet = new Set(repo.files.map((f) => f.path));
  const chunks = [];
  const edges = [];

  for (const f of repo.files) {
    const fileChunks = chunkFile({
      filePath: f.path,
      content: f.content,
      language: f.language,
      sha: f.sha,
      repoId,
    });
    chunks.push(...fileChunks);
    edges.push(
      ...extractImports(f.content, f.path, f.language, repoFileSet).map(
        (e) => ({
          ...e,
          repoId,
        }),
      ),
    );
  }

  const bm25 = new BM25Index(chunks);

  function wrapCursor(rows) {
    let result = [...rows];
    const cursor = {
      sort(spec) {
        if (spec?.filePath) {
          result.sort(
            (a, b) =>
              a.filePath.localeCompare(b.filePath) ||
              (a.startLine || 0) - (b.startLine || 0),
          );
        }
        return cursor;
      },
      select() {
        return cursor;
      },
      limit(n) {
        result = result.slice(0, n);
        return cursor;
      },
      async lean() {
        return result;
      },
    };
    return cursor;
  }

  const ChunkModel = {
    find(query = {}) {
      let filtered = chunks;
      if (query.filePath?.$in) {
        const set = new Set(query.filePath.$in);
        filtered = filtered.filter((c) => set.has(c.filePath));
      } else if (query.filePath?.$regex) {
        filtered = filtered.filter((c) =>
          query.filePath.$regex.test(c.filePath),
        );
      } else if (query.chunkId?.$in) {
        const set = new Set(query.chunkId.$in);
        filtered = filtered.filter((c) => set.has(c.chunkId));
      }
      return wrapCursor(filtered);
    },
    async distinct(field) {
      return [...new Set(chunks.map((c) => c[field]).filter(Boolean))];
    },
  };

  const EdgeModel = {
    find() {
      return wrapCursor(edges);
    },
    async distinct(field, filter = {}) {
      let matched = edges;
      if (filter.toFile?.$in) {
        const set = new Set(filter.toFile.$in);
        matched = matched.filter((e) => set.has(e.toFile));
      } else if (filter.fromFile?.$in) {
        const set = new Set(filter.fromFile.$in);
        matched = matched.filter((e) => set.has(e.fromFile));
      }
      return [...new Set(matched.map((e) => e[field]).filter(Boolean))];
    },
  };

  let evalEmbedder = null;
  let qdrant = null;
  let embedCostUsd = 0;

  if (enableVector) {
    const trackingOpenAI = useFixture
      ? {
          embed: async ({ texts }) => ({
            vectors: createFixtureHashVectors(texts),
            usage: { totalTokens: 0 },
            costUsd: 0,
            fixture: true,
          }),
        }
      : {
          embed: async (opts) => {
            const res = await openai.embed(opts);
            embedCostUsd += res.costUsd || 0;
            return res;
          },
        };

    evalEmbedder = createEmbedder({
      openai: trackingOpenAI,
      redisClient: null,
      diskCachePath: useFixture ? null : diskCachePath,
    });

    const chunkVectors = await evalEmbedder.embedChunks(chunks, {
      runId: embedRunId || `eval-embed-${repo.repoId}-${Date.now()}`,
      repoId,
      maxTokensPerRepo: INGEST_CAPS.maxEmbedTokensPerRepo,
    });

    qdrant = {
      async vectorSearch(_repoId, queryVec, { topK = 20 } = {}) {
        const scored = [];
        for (let i = 0; i < chunks.length; i++) {
          const vec = chunkVectors[i];
          if (!vec) continue;
          scored.push({
            chunkId: chunks[i].chunkId,
            filePath: chunks[i].filePath,
            startLine: chunks[i].startLine,
            endLine: chunks[i].endLine,
            score: cosineSimilarity(queryVec, vec),
            source: "vector",
          });
        }
        scored.sort((a, b) => b.score - a.score);
        return scored.slice(0, topK);
      },
    };
  }

  const retriever = createRetriever({
    embedder: evalEmbedder,
    qdrant,
    searchBm25: async (_repoId, query, { topK = 20 } = {}) =>
      bm25.search(query, topK),
    ChunkModel,
    EdgeModel,
  });

  const builder = createContextBuilder({
    retriever,
    ChunkModel,
    EdgeModel,
  });

  return {
    chunks,
    edges,
    builder,
    consumeEmbedCostUsd: () => {
      const val = embedCostUsd;
      embedCostUsd = 0;
      return val;
    },
  };
}

export async function buildRagContextForRepo(
  repo,
  {
    maxTokens = EVAL_CONTEXT_MAX_TOKENS,
    enableVector = false,
    openai = defaultOpenAI,
    diskCachePath = EVAL_EMBED_CACHE_PATH,
    embedRunId = null,
    useFixture = false,
    preBuiltModels = null,
  } = {},
) {
  const models =
    preBuiltModels ||
    (await createInMemoryModels(repo, {
      enableVector,
      openai,
      diskCachePath,
      embedRunId,
      useFixture,
    }));
  const { chunks, builder, consumeEmbedCostUsd } = models;
  const changedPaths = (repo.commitData?.files || []).map((f) => f.filename);
  const changedFilesContent = repo.files
    .filter((f) => changedPaths.includes(f.path))
    .map((f) => ({ path: f.path, content: f.content, status: "modified" }));

  const ctx = await builder.build({
    repoId: repo.repoId,
    repoName: repo.repoName,
    repoOwner: repo.repoOwner,
    repoStructure: buildDirectoryTree(repo.files.map((f) => f.path)),
    existingReadme: "",
    commitData: repo.commitData || null,
    changedFilesContent,
    mode: "full",
    maxTokens,
  });

  const includedIds = new Set(ctx.retrievedChunks.map((c) => c.chunkId));
  const droppedFiles = chunks
    .filter((c) => !includedIds.has(c.chunkId))
    .map((c) => ({
      chunkId: c.chunkId,
      filePath: c.filePath,
      tokens: c.tokens,
    }));

  const totalRepoTokens = chunks.reduce(
    (s, c) => s + (c.tokens || estimateTokens(c.content)),
    0,
  );

  if (totalRepoTokens > 20_000) {
    if (ctx.retrieval?.strategy !== "section-aware-rrf") {
      throw new Error(
        `Retrieval invariant failed for ${repo.repoName} (${totalRepoTokens} tokens): expected section-aware-rrf strategy, got ${ctx.retrieval?.strategy}`,
      );
    }
    if (
      !ctx.retrievedChunks?.length ||
      (totalRepoTokens > maxTokens && droppedFiles.length === 0)
    ) {
      throw new Error(
        `Retrieval invariant failed for ${repo.repoName} (${totalRepoTokens} tokens, budget=${maxTokens}): retrieval did not selectively slice chunks (retrieved=${ctx.retrievedChunks?.length || 0}, dropped=${droppedFiles.length})`,
      );
    }
  }

  return {
    ...ctx,
    embedCostUsd: consumeEmbedCostUsd(),
    retrieval: {
      ...ctx.retrieval,
      hasCommitDiff: Boolean(
        repo.commitData?.files?.length || repo.commitData?.message,
      ),
      totalRepoFiles: repo.files.length,
      totalRepoTokens,
      maxBudgetTokens: maxTokens,
      droppedFiles,
    },
  };
}

/**
 * Legacy truncated context (no BM25/Qdrant/symbol-graph retrieval):
 * uses production `selectImportantFiles(tree, 50)` trimmed to 200 lines/file
 * and capped at <= 20K tokens. Shared by both `legacy` and `render-legacy-ctx` arms.
 */
export function buildLegacyContextForRepo(
  repo,
  { maxTokens = EVAL_CONTEXT_MAX_TOKENS } = {},
) {
  const tree = repo.files.map((f) => ({ path: f.path, type: "blob" }));
  const selectedPaths = selectImportantFiles(tree, 50);
  const byPath = new Map(repo.files.map((f) => [f.path, f]));
  const repoStructure = buildDirectoryTree(repo.files.map((f) => f.path));

  const fullCodebase = [];
  const legacyChunks = [];
  const manifestFiles = {};
  let remaining = Math.max(0, maxTokens - estimateTokens(repoStructure) - 500);

  for (const p of selectedPaths) {
    const f = byPath.get(p);
    if (!f) continue;
    const truncated = String(f.content || "")
      .split("\n")
      .slice(0, 200)
      .join("\n");
    const tok = estimateTokens(truncated);
    if (tok > remaining) continue;
    remaining -= tok;

    fullCodebase.push({
      path: f.path,
      language: f.language,
      content: truncated,
    });
    legacyChunks.push({
      chunkId: `${repo.repoId}:legacy:${f.path}:0`,
      repoId: String(repo.repoId),
      filePath: f.path,
      content: truncated,
      startLine: 1,
      endLine: truncated.split("\n").length,
      tokens: tok,
      chunkType: "legacy-truncated",
    });

    if (MANIFEST_FILE_RE.test(f.path)) {
      manifestFiles[f.path] = truncated;
    }
  }

  const changedPaths = (repo.commitData?.files || []).map((f) => f.filename);
  const changedFiles = repo.files
    .filter((f) => changedPaths.includes(f.path))
    .map((f) => ({ path: f.path, content: f.content, status: "modified" }));

  // Build local edges visible purely inside the truncated files (no repo-wide graph lookup)
  const truncatedSet = new Set(fullCodebase.map((f) => f.path));
  const localEdges = fullCodebase.flatMap((f) =>
    extractImports(f.content, f.path, f.language, truncatedSet),
  );

  const legacyRagContext = {
    repoId: String(repo.repoId),
    repoName: repo.repoName,
    repoOwner: repo.repoOwner,
    repoStructure,
    existingReadme: "",
    commitDiff: formatCommitDiff(repo.commitData || {}),
    changedFiles,
    retrievedChunks: legacyChunks,
    manifestFiles,
    symbolEdges: localEdges,
    retrieval: {
      strategy: "legacy-truncated",
      query: "(none)",
      totalChunks: legacyChunks.length,
      totalTokens: maxTokens - remaining,
    },
  };

  return {
    fullCodebase,
    legacyRagContext,
    repoStructure,
  };
}

function createFixtureClientForRepo(repo) {
  const byIdPath = path.join(REPO_FIXTURES_DIR, `${repo.repoId}.json`);
  const fixture = fs.existsSync(byIdPath)
    ? JSON.parse(fs.readFileSync(byIdPath, "utf8"))
    : null;

  const pkg = repo.files.find((f) => f.path === "package.json");
  let pkgScripts = {};
  if (pkg) {
    try {
      pkgScripts = JSON.parse(pkg.content)?.scripts || {};
    } catch {
      pkgScripts = {};
    }
  }

  const entryPoints = Object.keys(pkgScripts)
    .slice(0, 3)
    .map((k) => ({
      command: `npm run ${k}`,
      scriptKey: k,
      evidence: "package.json:1",
    }));

  const fallbackFile =
    repo.files.find((f) => !MANIFEST_FILE_RE.test(f.path)) || repo.files[0];

  return {
    async chat({ callerLabel }) {
      if (fixture?.[callerLabel]) {
        const payload = fixture[callerLabel];
        return {
          text: typeof payload === "string" ? payload : JSON.stringify(payload),
          usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 },
          costUsd: 0,
          fixture: true,
        };
      }

      // Deterministic repo-grounded synthetic fixture fallback for real cloned repos in FIXTURE_MODE
      const fallbackMap = {
        "fact-sheet": {
          projectType: repo.projectType || "library",
          stack: [
            {
              name: repo.language === "python" ? "Python" : "Node.js",
              role: "Runtime",
              evidence: `${fallbackFile?.path || "package.json"}:1`,
            },
            ...(pkg
              ? [
                  {
                    name: "JavaScript",
                    role: "Language",
                    evidence: "package.json:1",
                  },
                ]
              : []),
          ],
          entryPoints,
          envVars: [],
          apiRoutes: [],
          features: fallbackFile
            ? [
                {
                  description: `Implements core functionality in ${fallbackFile.path}`,
                  evidence: `${fallbackFile.path}:1`,
                },
              ]
            : [],
          mermaidNodes: [],
          mermaidEdges: [],
          hasLicense: repo.files.some((f) => /^license/i.test(f.path)),
          licenseType: null,
          hasTests: repo.files.some((f) => /test|spec/i.test(f.path)),
          testRunner: pkgScripts.test || null,
          hasCI: repo.files.some((f) =>
            f.path.startsWith(".github/workflows/"),
          ),
          ciWorkflowFile:
            repo.files
              .find((f) => f.path.startsWith(".github/workflows/"))
              ?.path.split("/")
              .pop() || null,
        },
        "prose-slots": {
          tagline: `${repo.repoName} software repository.`,
          overview: `${repo.repoName} provides functionality implemented across ${repo.files.length} repository files.`,
          features: fallbackFile
            ? [
                {
                  index: 0,
                  text: `Implements core logic in ${fallbackFile.path}`,
                },
              ]
            : [],
          howItWorks: "",
        },
        "eval-legacy": [
          `# ${repo.repoName}`,
          ``,
          `## Overview`,
          ``,
          `${repo.repoName} documentation generated from truncated legacy context.`,
          ``,
          `## Usage`,
          ``,
          entryPoints[0]
            ? `Run \`${entryPoints[0].command}\`.`
            : `Inspect \`${fallbackFile?.path || repo.files[0]?.path || "index.js"}\`.`,
        ].join("\n"),
        "eval-judge": {
          judgments: Array.from({ length: 15 }, (_, idx) => ({
            index: idx,
            verdict: "supported",
            reason: "Fixture offline verdict",
          })),
        },
        repair: { fixes: [] },
      };

      const chosen = fallbackMap[callerLabel] || { ok: true };
      return {
        text: typeof chosen === "string" ? chosen : JSON.stringify(chosen),
        usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 },
        costUsd: 0,
        fixture: true,
      };
    },
  };
}

function extractCombinedMetrics(
  gateReport,
  qualityReport,
  readme,
  judgeRes = null,
  rubricReport = null,
) {
  const countGate = (report, name) =>
    report?.gates?.find((g) => g.gate === name)?.issues?.length ?? 0;

  return {
    invalidPaths: countGate(gateReport, "paths"),
    invalidCommands: countGate(gateReport, "commands"),
    ungroundedEnvVars: countGate(gateReport, "envVars"),
    disallowedLinks: countGate(gateReport, "links"),
    ungroundedFeatures: countGate(gateReport, "features"),
    inlineLineRefs: countGate(gateReport, "inlineLineRefs"),
    qualityIssues: qualityReport?.issues?.length ?? 0,
    rubricIssues: rubricReport?.issues?.length ?? 0,
    rubricChecks: rubricReport?.checks || null,
    hallucinationRate: judgeRes ? judgeRes.hallucinationRate : null,
    unverifiableRate: judgeRes ? (judgeRes.unverifiableRate ?? 0) : null,
    supportedCount: judgeRes ? (judgeRes.supportedCount ?? 0) : 0,
    contradictedCount: judgeRes ? (judgeRes.contradictedCount ?? 0) : 0,
    unverifiableCount: judgeRes ? (judgeRes.unverifiableCount ?? 0) : 0,
    claimsCount: judgeRes ? judgeRes.claims.length : 0,
    readmeTokens: estimateTokens(readme),
  };
}

function saveGeneratedReadme(repoName, arm, readme, rep = null) {
  fs.mkdirSync(READMES_DIR, { recursive: true });
  const target = path.join(READMES_DIR, `${repoName}.${arm}.md`);
  fs.writeFileSync(target, readme || "", "utf8");
  if (rep != null) {
    fs.writeFileSync(
      path.join(READMES_DIR, `${repoName}.${arm}.r${rep}.md`),
      readme || "",
      "utf8",
    );
  }
  return target;
}

function saveGeneratedSidecar(repoName, arm, sidecar, rep = null) {
  fs.mkdirSync(READMES_DIR, { recursive: true });
  const target = path.join(READMES_DIR, `${repoName}.${arm}.evidence.json`);
  const payload = JSON.stringify(
    sidecar || {
      repoName,
      arm,
      generatedAt: new Date().toISOString(),
      citations: [],
    },
    null,
    2,
  );
  fs.writeFileSync(target, payload, "utf8");
  if (rep != null) {
    fs.writeFileSync(
      path.join(READMES_DIR, `${repoName}.${arm}.r${rep}.evidence.json`),
      payload,
      "utf8",
    );
  }
  return target;
}

function isTupleCompleted(completedKeys, repo, arm, rep) {
  if (!completedKeys || completedKeys.size === 0) return false;
  return (
    completedKeys.has(`${repo.repoId}::${arm}::${rep}`) ||
    completedKeys.has(`${repo.repoName}::${arm}::${rep}`)
  );
}

function measureRepoTokens(repo) {
  if (typeof repo.tokenCount === "number" && repo.tokenCount > 0) {
    return repo.tokenCount;
  }
  return (repo.files || []).reduce(
    (s, f) => s + estimateTokens(f.content || ""),
    0,
  );
}

function getEffectiveArmsForRepo(
  repo,
  baseArms,
  { budgetExperiment = false } = {},
) {
  const result = [...baseArms];
  const tokens = measureRepoTokens(repo);
  if (
    budgetExperiment &&
    tokens > 20_000 &&
    result.includes("rag-vector") &&
    !result.includes("rag-vector-40k")
  ) {
    const idx = result.indexOf("rag-vector");
    result.splice(idx + 1, 0, "rag-vector-40k");
  }
  return result;
}

function loadCachedEmbeddingKeys(diskCachePath = EVAL_EMBED_CACHE_PATH) {
  try {
    if (diskCachePath && fs.existsSync(diskCachePath)) {
      const obj = JSON.parse(fs.readFileSync(diskCachePath, "utf8"));
      return new Set(Object.keys(obj || {}));
    }
  } catch {
    // ignore malformed cache file
  }
  return new Set();
}

function embedCacheKeyForText(text) {
  const normalized = !text
    ? " "
    : text.length > 24_000
      ? text.slice(0, 24_000)
      : text;
  const digest = createHash("sha256").update(normalized).digest("hex");
  return `embed:${OPENAI_MODELS.EMBED}:${EMBED_DIMENSIONS}:${digest}`;
}

/**
 * Compute deterministic pre-flight DRY_RUN cost estimate (expected & uncached)
 * for all remaining uncompleted (repo, arm, rep) runs + uncached embeddings. Zero API calls made.
 */
export async function estimateSuiteCost({
  repos,
  arms = ALL_ARMS,
  reps = 2,
  contextBudget = EVAL_CONTEXT_MAX_TOKENS,
  budgetExperiment = false,
  repoRepsMap = null,
  completedKeys = null,
  diskCachePath = EVAL_EMBED_CACHE_PATH,
}) {
  let totalGenInput = 0;
  let totalGenCached = 0;
  let totalJudgeInput = 0;
  let totalJudgeCached = 0;
  let totalOut = 0;
  let totalEmbedTokens = 0;
  let pendingRuns = 0;
  const cachedEmbedKeys = loadCachedEmbeddingKeys(diskCachePath);

  for (const repo of repos) {
    const repoArms = getEffectiveArmsForRepo(repo, arms, { budgetExperiment });
    const targetReps = getTargetRepsForRepo(repo, reps, repoRepsMap);
    const pendingByArm = new Map(repoArms.map((arm) => [arm, []]));
    for (const rep of targetReps) {
      for (const arm of repoArms) {
        if (!isTupleCompleted(completedKeys, repo, arm, rep)) {
          pendingByArm.get(arm).push(rep);
        }
      }
    }
    const repoPendingCount = [...pendingByArm.values()].reduce(
      (s, arr) => s + arr.length,
      0,
    );
    if (repoPendingCount === 0) continue;

    const needsVec20 = (pendingByArm.get("rag-vector")?.length || 0) > 0;
    const needsVec40 = (pendingByArm.get("rag-vector-40k")?.length || 0) > 0;
    const needsBm25 = (pendingByArm.get("rag-bm25")?.length || 0) > 0;
    const needsLegacy =
      (pendingByArm.get("render-legacy-ctx")?.length || 0) > 0 ||
      (pendingByArm.get("legacy")?.length || 0) > 0;

    if (needsVec20 || needsVec40) {
      let cappedChunkTokens = 0;
      for (const f of repo.files) {
        const fChunks = chunkFile({
          filePath: f.path,
          content: f.content,
          language: f.language,
          sha: f.sha,
          repoId: String(repo.repoId),
        });
        for (const c of fChunks) {
          const tok = Math.max(1, estimateTokens(c.content || ""));
          if (cappedChunkTokens + tok > INGEST_CAPS.maxEmbedTokensPerRepo)
            break;
          cappedChunkTokens += tok;
          if (!cachedEmbedKeys.has(embedCacheKeyForText(c.content))) {
            totalEmbedTokens += tok;
          }
        }
      }
      totalEmbedTokens += 120;
    }

    const [ragCtxBase, ragCtx40, legacyData] = await Promise.all([
      needsVec20 || needsBm25
        ? buildRagContextForRepo(repo, {
            maxTokens: contextBudget,
            enableVector: false,
          })
        : Promise.resolve(null),
      needsVec40
        ? buildRagContextForRepo(repo, {
            maxTokens: 40_000,
            enableVector: false,
          })
        : Promise.resolve(null),
      needsLegacy
        ? Promise.resolve(
            buildLegacyContextForRepo(repo, { maxTokens: contextBudget }),
          )
        : Promise.resolve(null),
    ]);

    const evidenceProbe = buildIndependentJudgeEvidence({
      repoStructure: buildDirectoryTree(repo.files.map((f) => f.path)),
      repoFiles: repo.files,
      readmes: repo.files.slice(0, 6).map((f) => `\`${f.path}\``),
      maxTokens: EVAL_JUDGE_EVIDENCE_TOKENS,
    });
    const evidenceEstimate = Math.max(800, evidenceProbe.tokensUsed);

    const perArmSpec = {
      "rag-vector": ragCtxBase
        ? {
            genIn:
              estimateTokens(FACT_SHEET_INSTRUCTIONS) +
              (ragCtxBase.retrieval.totalTokens || 2000) +
              estimateTokens(PROSE_SLOTS_INSTRUCTIONS) +
              1200,
            genOut: 950,
            judgeIn: evidenceEstimate + 700,
            judgeOut: 700,
          }
        : null,
      "rag-vector-40k": ragCtx40
        ? {
            genIn:
              estimateTokens(FACT_SHEET_INSTRUCTIONS) +
              (ragCtx40.retrieval.totalTokens || 2000) +
              estimateTokens(PROSE_SLOTS_INSTRUCTIONS) +
              1200,
            genOut: 950,
            judgeIn: evidenceEstimate + 700,
            judgeOut: 700,
          }
        : null,
      "rag-bm25": ragCtxBase
        ? {
            genIn:
              estimateTokens(FACT_SHEET_INSTRUCTIONS) +
              (ragCtxBase.retrieval.totalTokens || 2000) +
              estimateTokens(PROSE_SLOTS_INSTRUCTIONS) +
              1200,
            genOut: 950,
            judgeIn: evidenceEstimate + 700,
            judgeOut: 700,
          }
        : null,
      "render-legacy-ctx": legacyData
        ? {
            genIn:
              estimateTokens(FACT_SHEET_INSTRUCTIONS) +
              (legacyData.legacyRagContext.retrieval.totalTokens || 2000) +
              estimateTokens(PROSE_SLOTS_INSTRUCTIONS) +
              1200,
            genOut: 950,
            judgeIn: evidenceEstimate + 700,
            judgeOut: 700,
          }
        : null,
      legacy: legacyData
        ? {
            genIn: estimateTokens(
              buildFullReadmePrompt({
                repoOwner: repo.repoOwner,
                repoName: repo.repoName,
                repoStructure: legacyData.repoStructure,
                commitDiff: legacyData.legacyRagContext.commitDiff,
                changedFiles: legacyData.legacyRagContext.changedFiles,
                fullCodebase: legacyData.fullCodebase,
              }).slice(0, contextBudget * 4),
            ),
            genOut: 1100,
            judgeIn: evidenceEstimate + 700,
            judgeOut: 700,
          }
        : null,
    };

    let judgeCallsForRepo = 0;
    for (const [arm, pendingList] of pendingByArm.entries()) {
      const spec = perArmSpec[arm];
      if (!spec || pendingList.length === 0) continue;
      pendingRuns += pendingList.length;
      totalGenInput += spec.genIn * pendingList.length;
      totalJudgeInput += spec.judgeIn * pendingList.length;
      totalOut += (spec.genOut + spec.judgeOut) * pendingList.length;
      if (pendingList.length > 1) {
        totalGenCached += spec.genIn * (pendingList.length - 1) * 0.65;
      }
      for (let i = 0; i < pendingList.length; i++) {
        if (judgeCallsForRepo > 0) {
          totalJudgeCached += evidenceEstimate * 0.8;
        }
        judgeCallsForRepo++;
      }
    }
  }

  const totalInput = totalGenInput + totalJudgeInput;
  const cachedPortion = totalGenCached + totalJudgeCached;
  const uncachedPortion = Math.max(0, totalInput - cachedPortion);

  const embedMicros = computeCostMicros({
    model: OPENAI_MODELS.EMBED,
    inputTokens: totalEmbedTokens,
    outputTokens: 0,
  });

  const expectedChatMicros = computeCostMicros({
    model: OPENAI_MODELS.CHAT,
    inputTokens: totalInput,
    cachedInputTokens: cachedPortion,
    outputTokens: totalOut,
  });

  const uncachedChatMicros = computeCostMicros({
    model: OPENAI_MODELS.CHAT,
    inputTokens: totalInput,
    cachedInputTokens: 0,
    outputTokens: totalOut,
  });

  const expectedMicros = expectedChatMicros + embedMicros;
  const uncachedMicros = uncachedChatMicros + embedMicros;

  return {
    pendingRuns,
    singleRepInputTokens:
      pendingRuns > 0 ? Math.round(totalInput / Math.max(1, pendingRuns)) : 0,
    totalInputTokens: totalInput,
    totalExpectedOutputTokens: totalOut,
    totalEmbedTokens,
    embedUsd: embedMicros / MICRO_PER_USD,
    expectedUsd: expectedMicros / MICRO_PER_USD,
    uncachedUsd: uncachedMicros / MICRO_PER_USD,
    maxAllowedUsd: MAX_LIVE_EVAL_USD,
    uncachedInTokensComputed: uncachedPortion,
  };
}

export async function diagnoseRepository(
  repo,
  {
    useFixture = true,
    serviceTier = "flex",
    bypassCache = false,
    openai = defaultOpenAI,
    outPath = null,
  } = {},
) {
  const ragContext = await buildRagContextForRepo(repo);
  const noDiffContext = await buildRagContextForRepo({
    ...repo,
    commitData: null,
  });
  const repoTreePaths = repo.files.map((f) => f.path);
  const client = useFixture
    ? createFixtureClientForRepo(repo)
    : {
        chat: (opts) =>
          openai.chat({ retryOnTransient: true, bypassCache, ...opts }),
      };
  const resolvedTier =
    serviceTier === "auto" || serviceTier === "standard"
      ? undefined
      : serviceTier;

  const runId = `diag-${repo.repoId}-${Date.now()}`;
  const ragRes = await runRagPipeline({
    mode: "full",
    ragContext,
    repoTreePaths,
    runId,
    serviceTier: resolvedTier,
    bypassCache,
    openai: client,
  });

  const gateReport = runVerificationGates(ragRes.readme, {
    repoTreePaths,
    repoStructure: ragContext.repoStructure,
    ragContext,
    factSheet: ragRes.factSheet,
  });
  const qualityReport = runQualityChecks(ragRes.readme, {
    projectType: repo.projectType || ragRes.factSheet?.projectType,
  });

  const evidence = buildIndependentJudgeEvidence({
    repoStructure: ragContext.repoStructure,
    repoFiles: repo.files,
    readmes: [ragRes.readme],
  });

  const sampledClaims = extractClaimsForJudge(ragRes.readme, 15, 18);
  const judgeRes = await judgeReadmeFaithfulness({
    readme: ragRes.readme,
    evidenceText: evidence.evidenceText,
    repoId: repo.repoId,
    runId,
    bypassCache,
    serviceTier: resolvedTier,
    openai: client,
  });

  const flaggedClaims = (judgeRes.judgments || [])
    .filter((j) => j.verdict === "contradicted" || j.grounded === false)
    .map((j) => ({
      index: j.index,
      claim: j.claim || sampledClaims[j.index] || null,
      reason: j.reason,
      evidenceProvided: evidence.evidenceText,
    }));

  const diagnostic = {
    generatedAt: new Date().toISOString(),
    offline: Boolean(useFixture || process.env.FIXTURE_MODE === "true"),
    repo: {
      repoId: repo.repoId,
      repoName: repo.repoName,
      size: repo.size,
      source: repo.source || "inline-fixture",
      commitSha: repo.commitSha || "fixture",
      totalFiles: ragContext.retrieval.totalRepoFiles,
      totalTokens: ragContext.retrieval.totalRepoTokens,
    },
    retrievalStrategy: ragContext.retrieval.strategy,
    retrievalQueries: ragContext.retrieval.queries || [
      ragContext.retrieval.query,
    ],
    hasCommitDiff: ragContext.retrieval.hasCommitDiff,
    retrievedFiles: ragContext.retrieval.retrievedFiles,
    droppedFiles: ragContext.retrieval.droppedFiles,
    budget: {
      maxTokens: ragContext.retrieval.maxBudgetTokens,
      usedTokens: ragContext.retrieval.totalTokens,
      remainingTokens:
        ragContext.retrieval.maxBudgetTokens - ragContext.retrieval.totalTokens,
    },
    anchors: ragContext.retrieval.anchors,
    fullModeWithoutCommitDiff: {
      retrievalStrategy: noDiffContext.retrieval.strategy,
      retrievalQueries: noDiffContext.retrieval.queries,
      retrievedFiles: noDiffContext.retrieval.retrievedFiles,
      anchors: noDiffContext.retrieval.anchors,
      tokensUsed: noDiffContext.retrieval.totalTokens,
    },
    gatesPassed: gateReport.passed && qualityReport.passed,
    failedGates: [
      ...gateReport.failedGates,
      ...(qualityReport.passed ? [] : [qualityReport]),
    ],
    sampledClaims: sampledClaims.map((text, index) => ({ index, text })),
    judgeHallucinationRate: judgeRes.hallucinationRate,
    flaggedClaims,
    generatedReadme: ragRes.readme,
  };

  const targetOut =
    outPath || path.join(DIAGNOSTICS_DIR, `${repo.repoName}.json`);
  fs.mkdirSync(path.dirname(targetOut), { recursive: true });
  fs.writeFileSync(targetOut, JSON.stringify(diagnostic, null, 2), "utf8");

  return { diagnostic, outPath: targetOut };
}

export async function evaluateRepository(
  repo,
  {
    arms = ALL_ARMS,
    reps = 2,
    contextBudget = EVAL_CONTEXT_MAX_TOKENS,
    budgetExperiment = false,
    targetReps = null,
    completedKeys = null,
    useFixture = false,
    skipJudge = false,
    noCache = false,
    serviceTier = "flex",
    openai = defaultOpenAI,
    maxCumulativeUsd = MAX_LIVE_EVAL_USD,
    runningCostRef = { usd: 0 },
    saveReadmes = false,
    onRepComplete = null,
  } = {},
) {
  const repoArms = getEffectiveArmsForRepo(repo, arms, { budgetExperiment });
  const repList =
    Array.isArray(targetReps) && targetReps.length > 0
      ? targetReps
      : Array.from({ length: reps }, (_, i) => i + 1);
  const pendingArmsAnyRep = repoArms.filter((arm) =>
    repList.some((rep) => !isTupleCompleted(completedKeys, repo, arm, rep)),
  );
  if (pendingArmsAnyRep.length === 0) {
    return [];
  }

  const needsVec20 = pendingArmsAnyRep.includes("rag-vector");
  const needsVec40 = pendingArmsAnyRep.includes("rag-vector-40k");
  const needsBm25 = pendingArmsAnyRep.includes("rag-bm25");
  const needsLegacy =
    pendingArmsAnyRep.includes("render-legacy-ctx") ||
    pendingArmsAnyRep.includes("legacy");

  const vectorModels =
    needsVec20 || needsVec40
      ? await createInMemoryModels(repo, {
          enableVector: true,
          openai,
          diskCachePath: EVAL_EMBED_CACHE_PATH,
          embedRunId: `eval-embed-${repo.repoId}-${Date.now()}`,
          useFixture,
        })
      : null;

  const bm25Models = needsBm25
    ? await createInMemoryModels(repo, {
        enableVector: false,
        openai,
        useFixture,
      })
    : null;

  const ragVector20Context = needsVec20
    ? await buildRagContextForRepo(repo, {
        maxTokens: contextBudget,
        enableVector: true,
        openai,
        useFixture,
        preBuiltModels: vectorModels,
      })
    : null;

  const ragVector40Context = needsVec40
    ? await buildRagContextForRepo(repo, {
        maxTokens: 40_000,
        enableVector: true,
        openai,
        useFixture,
        preBuiltModels: vectorModels,
      })
    : null;

  const ragBm25Context = needsBm25
    ? await buildRagContextForRepo(repo, {
        maxTokens: contextBudget,
        enableVector: false,
        openai,
        useFixture,
        preBuiltModels: bm25Models,
      })
    : null;

  const legacyData = needsLegacy
    ? buildLegacyContextForRepo(repo, { maxTokens: contextBudget })
    : null;

  const repoTreePaths = repo.files.map((f) => f.path);
  const client = useFixture
    ? createFixtureClientForRepo(repo)
    : {
        chat: (opts) =>
          openai.chat({
            retryOnTransient: true,
            bypassCache: noCache,
            ...opts,
          }),
      };
  const resolvedTier =
    serviceTier === "auto" || serviceTier === "standard"
      ? undefined
      : serviceTier;
  const isLive =
    !useFixture &&
    process.env.FIXTURE_MODE !== "true" &&
    process.env.DRY_RUN !== "true";

  const entries = [];

  for (const rep of repList) {
    const armDrafts = [];

    for (const arm of repoArms) {
      if (isTupleCompleted(completedKeys, repo, arm, rep)) {
        continue;
      }
      if (isLive && runningCostRef.usd > maxCumulativeUsd) {
        throw new Error(
          `Aborting eval: live spend ($${runningCostRef.usd.toFixed(5)}) exceeded $${maxCumulativeUsd.toFixed(2)} limit`,
        );
      }

      const runId = `eval-${arm}-${repo.repoId}-r${rep}-${Date.now()}`;
      let readme = "";
      let factSheet = null;
      let evidenceSidecar = null;
      let callsMade = 0;
      let genCost = 0;
      let anyCacheHitZeroCost = false;
      let ctxUsed =
        ragBm25Context ||
        ragVector20Context ||
        ragVector40Context ||
        legacyData?.legacyRagContext;
      let armBudget = contextBudget;

      if (
        arm === "rag-vector" ||
        arm === "rag-vector-40k" ||
        arm === "rag-bm25"
      ) {
        ctxUsed =
          arm === "rag-vector-40k"
            ? ragVector40Context
            : arm === "rag-vector"
              ? ragVector20Context
              : ragBm25Context;
        armBudget = arm === "rag-vector-40k" ? 40_000 : contextBudget;
        const embedCharge = ctxUsed.embedCostUsd || 0;
        ctxUsed.embedCostUsd = 0; // Charge chunk embedding cost once cleanly when first consumed
        const res = await runRagPipeline({
          mode: "full",
          ragContext: ctxUsed,
          repoTreePaths,
          runId,
          serviceTier: resolvedTier,
          bypassCache: noCache,
          openai: client,
        });
        readme = res.readme;
        factSheet = res.factSheet;
        evidenceSidecar =
          res.evidenceSidecar ||
          (factSheet
            ? buildEvidenceSidecar({ repoName: repo.repoName, arm, factSheet })
            : null);
        callsMade = res.callsMade;
        genCost = (res.totalCostUsd || 0) + embedCharge;
        if (isLive && !noCache && genCost === 0) anyCacheHitZeroCost = true;
      } else if (arm === "render-legacy-ctx") {
        ctxUsed = legacyData.legacyRagContext;
        const res = await runRagPipeline({
          mode: "full",
          ragContext: legacyData.legacyRagContext,
          repoTreePaths,
          runId,
          serviceTier: resolvedTier,
          bypassCache: noCache,
          openai: client,
        });
        readme = res.readme;
        factSheet = res.factSheet;
        evidenceSidecar =
          res.evidenceSidecar ||
          (factSheet
            ? buildEvidenceSidecar({ repoName: repo.repoName, arm, factSheet })
            : null);
        callsMade = res.callsMade;
        genCost = res.totalCostUsd || 0;
        if (isLive && !noCache && genCost === 0) anyCacheHitZeroCost = true;
      } else if (arm === "legacy") {
        ctxUsed = legacyData.legacyRagContext;
        const legacyPrompt = buildFullReadmePrompt({
          repoOwner: repo.repoOwner,
          repoName: repo.repoName,
          repoStructure: legacyData.repoStructure,
          commitDiff: legacyData.legacyRagContext.commitDiff,
          changedFiles: legacyData.legacyRagContext.changedFiles,
          fullCodebase: legacyData.fullCodebase,
        }).slice(0, contextBudget * 4);

        const res = await client.chat({
          input: legacyPrompt,
          maxOutputTokens: 2000,
          effort: "low",
          serviceTier: resolvedTier,
          bypassCache: noCache,
          callerLabel: "eval-legacy",
          runId,
          repoId: repo.repoId,
        });
        readme = res.text;
        evidenceSidecar = {
          repoName: repo.repoName,
          arm: "legacy",
          generatedAt: new Date().toISOString(),
          citations: [],
        };
        callsMade = 1;
        genCost = res.costUsd || 0;
        if (isLive && !noCache && (genCost === 0 || res.cachedResponse)) {
          anyCacheHitZeroCost = true;
        }
      }

      const gateReport = runVerificationGates(readme, {
        repoTreePaths,
        repoStructure:
          ctxUsed?.repoStructure || buildDirectoryTree(repoTreePaths),
        ragContext: ctxUsed,
        factSheet,
        evidenceSidecar,
        disallowInlineLineRefs: true,
      });

      runningCostRef.usd += genCost;
      const qualityReport = runQualityChecks(readme, {
        projectType: repo.projectType || factSheet?.projectType,
      });
      const rubricReport = runRubricChecks(readme);

      if (saveReadmes) {
        saveGeneratedReadme(repo.repoName, arm, readme, rep);
        saveGeneratedSidecar(repo.repoName, arm, evidenceSidecar, rep);
      }

      armDrafts.push({
        arm,
        rep,
        runId,
        contextBudget: armBudget,
        readme,
        factSheet,
        evidenceSidecar,
        callsMade,
        genCost,
        anyCacheHitZeroCost,
        gateReport,
        qualityReport,
        rubricReport,
        ctxUsed,
        retrieverContributions:
          ctxUsed?.retrieval?.retrieverContributions || null,
      });
    }

    if (armDrafts.length === 0) continue;

    // Shared independent evidence set across all arms for this (repo, rep)
    const evidence = buildIndependentJudgeEvidence({
      repoStructure: buildDirectoryTree(repo.files.map((f) => f.path)),
      repoFiles: repo.files,
      readmes: armDrafts.map((d) => d.readme),
      sidecars: armDrafts.map((d) => d.evidenceSidecar).filter(Boolean),
      maxTokens: EVAL_JUDGE_EVIDENCE_TOKENS,
    });

    const repEntries = [];
    for (const draft of armDrafts) {
      let judgeRes = null;
      if (!skipJudge) {
        if (isLive && runningCostRef.usd > maxCumulativeUsd) {
          throw new Error(
            `Aborting eval before judge: live spend ($${runningCostRef.usd.toFixed(5)}) exceeded $${maxCumulativeUsd.toFixed(2)} limit`,
          );
        }
        judgeRes = await judgeReadmeFaithfulness({
          readme: draft.readme,
          evidenceText: evidence.evidenceText,
          sidecar: draft.evidenceSidecar,
          repoId: repo.repoId,
          runId: draft.runId,
          bypassCache: noCache,
          serviceTier: resolvedTier,
          openai: client,
        });
        runningCostRef.usd += judgeRes.costUsd || 0;
        if (
          isLive &&
          !noCache &&
          judgeRes.claims.length > 0 &&
          judgeRes.costUsd === 0
        ) {
          draft.anyCacheHitZeroCost = true;
        }
      }

      const totalCost = draft.genCost + (judgeRes?.costUsd || 0);
      if (
        isLive &&
        !noCache &&
        (totalCost === 0 || draft.anyCacheHitZeroCost)
      ) {
        throw new Error(
          `Eval integrity check failed: live run returned $0.00 cost for ${repo.repoName} (${draft.arm}, rep ${rep}) without --no-cache`,
        );
      }

      const entry = {
        runId: draft.runId,
        repoId: repo.repoId,
        repoName: repo.repoName,
        size: repo.size,
        mode: draft.arm,
        rep: draft.rep,
        contextBudget: draft.contextBudget,
        retrieverContributions: draft.retrieverContributions,
        passedVerificationGates: draft.gateReport.passed,
        passedRubric: draft.rubricReport.passed,
        passedTemplateChecks: draft.qualityReport.passed,
        passedAllGates: draft.gateReport.passed && draft.rubricReport.passed,
        callsMade: draft.callsMade,
        costUsd: totalCost,
        metrics: extractCombinedMetrics(
          draft.gateReport,
          draft.qualityReport,
          draft.readme,
          judgeRes,
          draft.rubricReport,
        ),
        rubricChecks: draft.rubricReport.checks,
        rubricIssues: draft.rubricReport.issues,
        qualityIssues: draft.qualityReport.issues,
        failedGates: draft.gateReport.failedGates,
        judgeVerdicts: judgeRes?.judgments || [],
        evidenceFilesUsed: evidence.includedFiles,
        readme: draft.readme,
      };
      entries.push(entry);
      repEntries.push(entry);
    }

    if (onRepComplete && repEntries.length > 0) {
      await onRepComplete(repEntries);
    }
  }

  return entries;
}

function persistEvalReportFiles({
  outPath,
  reportRepos,
  arms,
  reps,
  noCache,
  dryRunEstimate,
  spendSummary,
  allResults,
  runError,
}) {
  const markdown = formatEvalMarkdownReport({
    results: allResults,
    repos: reportRepos,
    arms,
    reps,
    noCache,
    dryRunEstimate,
    spendSummary,
  });

  if (outPath && allResults.length > 0) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, markdown, "utf8");

    const jsonOutPath = outPath.replace(/\.md$/i, ".json");
    fs.writeFileSync(
      jsonOutPath,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          incompleteReason: runError ? runError.message : null,
          repos: reportRepos.map((r) => ({
            repoId: r.repoId,
            repoName: r.repoName,
            size: r.size,
            projectType: r.projectType,
            source: r.source || "inline-fixture",
            commitSha: r.commitSha || "fixture",
            fileCount: r.fileCount ?? r.files?.length ?? 0,
            tokenCount: r.tokenCount ?? 0,
          })),
          arms,
          reps,
          noCache,
          dryRunEstimate,
          spendSummary,
          results: allResults.map((r) => ({
            runId: r.runId,
            repoId: r.repoId,
            repoName: r.repoName,
            size: r.size,
            arm: r.mode,
            mode: r.mode,
            rep: r.rep,
            contextBudget: r.contextBudget || null,
            retrieverContributions: r.retrieverContributions || null,
            passedVerificationGates:
              r.passedVerificationGates ?? r.passedAllGates,
            passedRubric: r.passedRubric ?? r.passedAllGates,
            passedTemplateChecks:
              r.passedTemplateChecks ?? (r.metrics?.qualityIssues || 0) === 0,
            passedAllGates: r.passedAllGates,
            costUsd: r.costUsd,
            metrics: r.metrics,
            rubricChecks: r.rubricChecks || r.metrics?.rubricChecks || null,
            rubricIssues: r.rubricIssues || [],
            qualityIssues: r.qualityIssues,
            failedGates: r.failedGates,
            evidenceFilesUsed: r.evidenceFilesUsed,
            judgeVerdicts: r.judgeVerdicts,
          })),
        },
        null,
        2,
      ),
      "utf8",
    );
  }

  return markdown;
}

export async function runEvalSuite({
  repos = null,
  repoNames = null,
  repoReps = null,
  mode = "all",
  reps = 1,
  contextBudget = EVAL_CONTEXT_MAX_TOKENS,
  budgetExperiment = false,
  useFixture = false,
  useReal = false,
  skipJudge = false,
  noCache = false,
  dryRun = false,
  resume = false,
  maxLiveUsd = MAX_LIVE_EVAL_USD,
  serviceTier = "flex",
  outPath = null,
  openai = defaultOpenAI,
  governor = defaultGovernor,
} = {}) {
  const baseArms = resolveArms(mode);
  const repoRepsMap =
    repoReps instanceof Map ? repoReps : parseRepoRepsSpec(repoReps);

  const effectiveRepoNames = repoNames?.length
    ? repoNames
    : repoRepsMap?.size
      ? [...repoRepsMap.keys()]
      : null;

  const isRealRun =
    useReal || (!useFixture && process.env.FIXTURE_MODE !== "true");
  const fullPool = repos
    ? repos
    : isRealRun
      ? loadRealEvalRepos({ repoNames: effectiveRepoNames })
      : EVAL_REPOS;

  const selected = repos
    ? repos
    : effectiveRepoNames?.length && !isRealRun
      ? fullPool.filter(
          (r) =>
            effectiveRepoNames.includes(r.repoName) ||
            effectiveRepoNames.includes(r.repoId),
        )
      : fullPool;

  const arms =
    budgetExperiment &&
    selected.some((r) => measureRepoTokens(r) > 20_000) &&
    baseArms.includes("rag-vector") &&
    !baseArms.includes("rag-vector-40k")
      ? (() => {
          const copy = [...baseArms];
          copy.splice(copy.indexOf("rag-vector") + 1, 0, "rag-vector-40k");
          return copy;
        })()
      : baseArms;

  const jsonOutPath = outPath ? outPath.replace(/\.md$/i, ".json") : null;
  const completedKeys = new Set();
  const savedResults = [];
  const savedRepos = [];

  if (resume && jsonOutPath && fs.existsSync(jsonOutPath)) {
    const existing = JSON.parse(fs.readFileSync(jsonOutPath, "utf8"));
    for (const sr of existing.repos || []) savedRepos.push(sr);
    for (const r of existing.results || []) {
      const normalized = {
        ...r,
        mode: r.mode || r.arm,
        rep: r.rep ?? 1,
      };
      savedResults.push(normalized);
      completedKeys.add(
        `${normalized.repoId}::${normalized.mode}::${normalized.rep}`,
      );
      completedKeys.add(
        `${normalized.repoName}::${normalized.mode}::${normalized.rep}`,
      );
    }
  }

  const repoMetaByKey = new Map();
  for (const r of savedRepos) {
    repoMetaByKey.set(r.repoName || r.repoId, r);
  }
  for (const r of selected) {
    repoMetaByKey.set(r.repoName || r.repoId, r);
  }
  const reportRepos = [...repoMetaByKey.values()];

  const dryRunEstimate = await estimateSuiteCost({
    repos: selected,
    arms: baseArms,
    reps,
    contextBudget,
    budgetExperiment,
    repoRepsMap,
    completedKeys,
  });

  if ((dryRun || process.env.DRY_RUN === "true") && !useFixture) {
    console.log(
      `[DRY_RUN] Cost estimate for ${dryRunEstimate.pendingRuns} pending run(s) (${selected.length} repo(s), contextBudget=${contextBudget}, budgetExperiment=${budgetExperiment}): expected=$${dryRunEstimate.expectedUsd.toFixed(5)} (embed=$${dryRunEstimate.embedUsd.toFixed(5)}) uncached=$${dryRunEstimate.uncachedUsd.toFixed(5)} limit=$${maxLiveUsd.toFixed(2)}`,
    );
  }

  if (!useFixture && process.env.FIXTURE_MODE !== "true") {
    if (dryRunEstimate.expectedUsd > maxLiveUsd) {
      throw new Error(
        `DRY_RUN pre-flight aborted: estimated expected cost $${dryRunEstimate.expectedUsd.toFixed(5)} exceeds $${maxLiveUsd.toFixed(2)} limit`,
      );
    }
  }

  if (dryRun || process.env.DRY_RUN === "true") {
    const markdown = formatEvalMarkdownReport({
      results: savedResults,
      repos: reportRepos,
      arms,
      reps,
      noCache,
      dryRunEstimate,
      spendSummary: null,
    });
    return {
      results: savedResults,
      repos: reportRepos,
      dryRunEstimate,
      spendSummary: null,
      markdown,
    };
  }

  const runningCostRef = { usd: 0 };
  const allResults = [...savedResults];
  let runError = null;

  const readSpendSummary = async () => {
    if (!useFixture && process.env.FIXTURE_MODE !== "true") {
      try {
        return await governor.getSpendSummary({ evalMode: true });
      } catch {
        return null;
      }
    }
    return {
      totalUsd: 0,
      todayUsd: 0,
      hardCapUsd: 1.0,
      dailyCapUsd: 0.3,
      circuitOpen: false,
    };
  };

  try {
    for (const repo of selected) {
      const targetReps = getTargetRepsForRepo(repo, reps, repoRepsMap);
      await evaluateRepository(repo, {
        arms: baseArms,
        reps,
        contextBudget,
        budgetExperiment,
        targetReps,
        completedKeys,
        useFixture,
        skipJudge,
        noCache,
        serviceTier,
        openai,
        maxCumulativeUsd: maxLiveUsd,
        runningCostRef,
        saveReadmes:
          !useFixture &&
          process.env.FIXTURE_MODE !== "true" &&
          !dryRun &&
          process.env.DRY_RUN !== "true",
        onRepComplete: async (repEntries) => {
          allResults.push(...repEntries);
          for (const e of repEntries) {
            completedKeys.add(`${e.repoId}::${e.mode}::${e.rep}`);
            completedKeys.add(`${e.repoName}::${e.mode}::${e.rep}`);
          }
          if (outPath) {
            const snapSpend = await readSpendSummary();
            persistEvalReportFiles({
              outPath,
              reportRepos,
              arms,
              reps,
              noCache,
              dryRunEstimate,
              spendSummary: snapSpend,
              allResults,
              runError: null,
            });
          }
        },
      });
    }
  } catch (err) {
    runError = err;
  }

  const spendSummary = await readSpendSummary();
  const markdown = persistEvalReportFiles({
    outPath,
    reportRepos,
    arms,
    reps,
    noCache,
    dryRunEstimate,
    spendSummary,
    allResults,
    runError,
  });

  if (runError) {
    throw runError;
  }

  return {
    results: allResults,
    repos: reportRepos,
    dryRunEstimate,
    spendSummary,
    markdown,
  };
}

export async function runJudgeOnly({
  readmesDir = READMES_DIR,
  outPath = path.resolve(RESULTS_DIR, "judge-recovered.md"),
  repoNames = null,
  useFixture = false,
  noCache = false,
  serviceTier = "standard",
  openai = defaultOpenAI,
  governor = defaultGovernor,
} = {}) {
  if (!fs.existsSync(readmesDir)) {
    throw new Error(`README directory not found: ${readmesDir}`);
  }

  const mdFiles = fs
    .readdirSync(readmesDir)
    .filter((f) => f.endsWith(".md"))
    .sort();

  const grouped = new Map();
  for (const fname of mdFiles) {
    const m = fname.match(
      /^(.+)\.(rag-vector|rag-bm25|rag|render-legacy-ctx|legacy)\.md$/,
    );
    if (!m) continue;
    const [, repoName, arm] = m;
    if (repoNames?.length && !repoNames.includes(repoName)) continue;
    if (!grouped.has(repoName)) grouped.set(repoName, []);
    grouped.get(repoName).push({
      arm,
      filePath: path.join(readmesDir, fname),
      readme: fs.readFileSync(path.join(readmesDir, fname), "utf8"),
    });
  }

  if (grouped.size === 0) {
    throw new Error(`No matching <repo>.<arm>.md files found in ${readmesDir}`);
  }

  const repos = loadRealEvalRepos({ repoNames: [...grouped.keys()] });
  const repoByName = new Map(repos.map((r) => [r.repoName, r]));
  const client = useFixture
    ? null
    : {
        chat: (opts) =>
          openai.chat({
            retryOnTransient: true,
            bypassCache: noCache,
            ...opts,
          }),
      };
  const resolvedTier =
    serviceTier === "auto" || serviceTier === "standard"
      ? undefined
      : serviceTier;
  const jsonOutPath = outPath.replace(/\.md$/i, ".json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const presentArms = [
    ...new Set([...grouped.values()].flat().map((e) => e.arm)),
  ];
  const results = [];
  const flushIncremental = async () => {
    let spendSummary = null;
    if (!useFixture && process.env.FIXTURE_MODE !== "true") {
      try {
        spendSummary = await governor.getSpendSummary({ evalMode: true });
      } catch {
        spendSummary = null;
      }
    }
    const markdown = formatEvalMarkdownReport({
      results,
      repos,
      arms: presentArms,
      reps: 1,
      noCache,
      spendSummary,
    });
    fs.writeFileSync(outPath, markdown, "utf8");
    fs.writeFileSync(
      jsonOutPath,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          mode: "judge-only",
          repos: repos.map((r) => ({
            repoId: r.repoId,
            repoName: r.repoName,
            size: r.size,
            projectType: r.projectType,
            source: r.source,
            commitSha: r.commitSha,
            fileCount: r.fileCount,
            tokenCount: r.tokenCount,
          })),
          spendSummary,
          results,
        },
        null,
        2,
      ),
      "utf8",
    );
    return { markdown, spendSummary };
  };

  for (const [repoName, armEntries] of grouped.entries()) {
    const repo = repoByName.get(repoName);
    if (!repo) continue;
    const repoTreePaths = repo.files.map((f) => f.path);
    const ragCtx = await buildRagContextForRepo(repo);

    for (const entry of armEntries) {
      const sidecarPath = entry.filePath.replace(/\.md$/, ".evidence.json");
      entry.sidecar = fs.existsSync(sidecarPath)
        ? JSON.parse(fs.readFileSync(sidecarPath, "utf8"))
        : null;
    }

    // Line-numbered evidence up to 30K tokens, identical across all arms of this repo
    const evidence = buildIndependentJudgeEvidence({
      repoStructure: buildDirectoryTree(repoTreePaths),
      repoFiles: repo.files,
      readmes: armEntries.map((a) => a.readme),
      sidecars: armEntries.map((a) => a.sidecar).filter(Boolean),
      maxTokens: EVAL_JUDGE_EVIDENCE_TOKENS,
    });

    const armClient = useFixture ? createFixtureClientForRepo(repo) : client;

    for (const entry of armEntries) {
      const sidecar = entry.sidecar;

      const gateReport = runVerificationGates(entry.readme, {
        repoTreePaths,
        repoStructure: ragCtx.repoStructure,
        ragContext: ragCtx,
        factSheet: null,
        evidenceSidecar: sidecar,
      });
      const qualityReport = runQualityChecks(entry.readme, {
        projectType: repo.projectType,
      });
      const rubricReport = runRubricChecks(entry.readme);

      const runId = `eval-judgeonly-${entry.arm}-${repo.repoId}-${Date.now()}`;
      const judgeRes = await judgeReadmeFaithfulness({
        readme: entry.readme,
        evidenceText: evidence.evidenceText,
        sidecar,
        repoId: repo.repoId,
        runId,
        bypassCache: noCache,
        serviceTier: resolvedTier,
        openai: armClient,
      });

      results.push({
        runId,
        repoId: repo.repoId,
        repoName: repo.repoName,
        size: repo.size,
        mode: entry.arm,
        rep: 1,
        passedVerificationGates: gateReport.passed,
        passedRubric: rubricReport.passed,
        passedTemplateChecks: qualityReport.passed,
        passedAllGates: gateReport.passed && rubricReport.passed,
        costUsd: judgeRes.costUsd || 0,
        metrics: extractCombinedMetrics(
          gateReport,
          qualityReport,
          entry.readme,
          judgeRes,
          rubricReport,
        ),
        rubricChecks: rubricReport.checks,
        rubricIssues: rubricReport.issues,
        qualityIssues: qualityReport.issues,
        failedGates: gateReport.failedGates,
        evidenceFilesUsed: evidence.includedFiles,
        judgeVerdicts: judgeRes.judgments,
      });

      await flushIncremental();
    }
  }

  const final = await flushIncremental();
  return { results, repos, markdown: final.markdown, outPath, jsonOutPath };
}

function parseCliArgs(argv) {
  const args = {
    mode: "all",
    reps: 2,
    contextBudget: EVAL_CONTEXT_MAX_TOKENS,
    budgetExperiment: true,
    useFixture: false,
    useReal: false,
    skipJudge: false,
    judgeOnly: false,
    noCache: false,
    dryRun: false,
    resume: false,
    maxUsd: MAX_LIVE_EVAL_USD,
    diagnose: null,
    serviceTier: "flex",
    repos: null,
    repoReps: null,
    out: path.resolve(RESULTS_DIR, "rag-v2-ab-report.md"),
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--fixture") args.useFixture = true;
    else if (a === "--real") args.useReal = true;
    else if (a === "--skip-judge") args.skipJudge = true;
    else if (a === "--judge-only") args.judgeOnly = true;
    else if (a === "--no-cache") args.noCache = true;
    else if (a === "--dry-run") args.dryRun = true;
    else if (a === "--resume") args.resume = true;
    else if (a === "--budget-experiment") args.budgetExperiment = true;
    else if (a === "--no-budget-experiment") args.budgetExperiment = false;
    else if (a === "--diagnose") {
      args.diagnose =
        argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
    } else if (a === "--mode" && argv[i + 1]) args.mode = argv[++i];
    else if (a === "--reps" && argv[i + 1])
      args.reps = Math.max(1, Number(argv[++i]) || 1);
    else if (a === "--context-budget" && argv[i + 1]) {
      const parsedBudget = Number(argv[++i]);
      if (Number.isFinite(parsedBudget) && parsedBudget > 0) {
        args.contextBudget = parsedBudget;
      }
    } else if (a === "--max-usd" && argv[i + 1]) {
      const parsedMax = Number(argv[++i]);
      if (Number.isFinite(parsedMax) && parsedMax > 0) {
        args.maxUsd = Math.min(MAX_LIVE_EVAL_USD, parsedMax);
      }
    } else if (a === "--service-tier" && argv[i + 1])
      args.serviceTier = argv[++i];
    else if (a === "--repos" && argv[i + 1]) {
      args.repos = argv[++i].split(",").map((s) => s.trim());
    } else if (a === "--repo-reps" && argv[i + 1]) {
      args.repoReps = argv[++i];
    } else if (a === "--out" && argv[i + 1]) args.out = path.resolve(argv[++i]);
  }
  return args;
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  await import("dotenv/config");
  const { closeAllRedisConnections } = await import("../utils/redis.js");
  const cli = parseCliArgs(process.argv.slice(2));
  let exitCode = 0;
  try {
    if (cli.diagnose) {
      const targetName =
        typeof cli.diagnose === "string"
          ? cli.diagnose
          : cli.repos?.[0] || "large-monorepo";
      const pool = cli.useReal ? loadRealEvalRepos() : EVAL_REPOS;
      const targetRepo = pool.find(
        (r) => r.repoName === targetName || r.repoId === targetName,
      );
      if (!targetRepo) {
        throw new Error(`Unknown diagnostic repository: ${targetName}`);
      }
      const { diagnostic, outPath } = await diagnoseRepository(targetRepo, {
        useFixture: cli.useFixture || process.env.FIXTURE_MODE === "true",
        bypassCache: cli.noCache,
        serviceTier: cli.serviceTier,
      });
      console.log(JSON.stringify(diagnostic, null, 2));
      console.log(`Diagnostic written to ${outPath}`);
    } else if (cli.judgeOnly) {
      const targetOut =
        cli.out === path.resolve(RESULTS_DIR, "rag-v2-ab-report.md")
          ? path.resolve(RESULTS_DIR, "judge-recovered.md")
          : cli.out;
      const { markdown, outPath } = await runJudgeOnly({
        outPath: targetOut,
        repoNames: cli.repos,
        useFixture: cli.useFixture || process.env.FIXTURE_MODE === "true",
        noCache: cli.noCache,
        serviceTier: cli.serviceTier,
      });
      console.log(markdown);
      console.log(`Recovered judge report written to ${outPath}`);
    } else {
      const { markdown } = await runEvalSuite({
        repoNames: cli.repos,
        repoReps: cli.repoReps,
        mode: cli.mode,
        reps: cli.reps,
        contextBudget: cli.contextBudget,
        budgetExperiment: cli.budgetExperiment,
        useFixture: cli.useFixture || process.env.FIXTURE_MODE === "true",
        useReal: cli.useReal,
        skipJudge: cli.skipJudge,
        noCache: cli.noCache,
        dryRun: cli.dryRun,
        resume: cli.resume,
        maxLiveUsd: cli.maxUsd,
        serviceTier: cli.serviceTier,
        outPath: cli.out,
      });
      console.log(markdown);
      if (!cli.dryRun && process.env.DRY_RUN !== "true") {
        console.log(`Report written to ${cli.out}`);
      }
    }
  } catch (err) {
    console.error("Eval harness failed:", err.message);
    exitCode = 1;
  } finally {
    await closeAllRedisConnections();
  }
  process.exit(exitCode);
}
