import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  basenameOf,
  CURATED_PRIORITIES,
  extensionOf,
  isIgnoredPath,
  isLockfile,
  isScannable,
} from "../utils/scan.filters.js";
import { shouldSkipFile, redactSecrets } from "../rag/secret.scanner.js";
import { INGEST_CAPS } from "../rag/chunker.js";
import { estimateTokens } from "../rag/openai.client.js";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REAL_REPOS_DIR = path.resolve(
  MODULE_DIR,
  "../../../evals/repos",
);

export function classifyRepoSizeByTokens(tokenCount) {
  if (tokenCount < 15_000) return "small";
  if (tokenCount <= 150_000) return "medium";
  return "large";
}

export const REAL_REPO_SPECS = [
  {
    dir: "clsx",
    repoId: "real-clsx",
    repoOwner: "lukeed",
    repoName: "clsx",
    language: "javascript",
    projectType: "library",
    source: "https://github.com/lukeed/clsx",
  },
  {
    dir: "records",
    repoId: "real-records",
    repoOwner: "kennethreitz",
    repoName: "records",
    language: "python",
    projectType: "library",
    source: "https://github.com/kennethreitz/records",
  },
  {
    dir: "json-server",
    repoId: "real-json-server",
    repoOwner: "typicode",
    repoName: "json-server",
    language: "typescript",
    projectType: "api",
    source: "https://github.com/typicode/json-server",
  },
  {
    dir: "polka",
    repoId: "real-polka",
    repoOwner: "lukeed",
    repoName: "polka",
    language: "javascript",
    projectType: "api",
    source: "https://github.com/lukeed/polka",
  },
  {
    dir: "bottle",
    repoId: "real-bottle",
    repoOwner: "bottlepy",
    repoName: "bottle",
    language: "python",
    projectType: "api",
    source: "https://github.com/bottlepy/bottle",
  },
  {
    dir: "koa",
    repoId: "real-koa",
    repoOwner: "koajs",
    repoName: "koa",
    language: "javascript",
    projectType: "api",
    source: "https://github.com/koajs/koa",
  },
  {
    dir: "express",
    repoId: "real-express",
    repoOwner: "expressjs",
    repoName: "express",
    language: "javascript",
    projectType: "api",
    source: "https://github.com/expressjs/express",
  },
  {
    dir: "zod",
    repoId: "real-zod",
    repoOwner: "colinhacks",
    repoName: "zod",
    language: "typescript",
    projectType: "library",
    source: "https://github.com/colinhacks/zod",
  },
  {
    dir: "pushdoc",
    repoId: "real-pushdoc",
    repoOwner: "SudeepKagi",
    repoName: "PushDoc",
    language: "mixed",
    projectType: "web-app",
    source: "https://github.com/SudeepKagi/PushDoc",
  },
];

function extToLanguage(relPath) {
  const ext = extensionOf(relPath);
  const map = {
    js: "javascript",
    mjs: "javascript",
    cjs: "javascript",
    jsx: "jsx",
    ts: "typescript",
    tsx: "tsx",
    py: "python",
    json: "json",
    yml: "yaml",
    yaml: "yaml",
    toml: "toml",
    md: "markdown",
    sh: "bash",
  };
  return map[ext] || "text";
}

function isRepoEvalEligibleFile(relPath) {
  const base = basenameOf(relPath);
  if (/^readme(?:\.[^.]+)?$/i.test(base)) return false;
  if (isIgnoredPath(relPath) || isLockfile(relPath)) return false;
  if (shouldSkipFile(relPath)) return false;
  if (CURATED_PRIORITIES[base] !== undefined) return true;
  if (/^license(?:\.[^.]+)?$/i.test(base)) return true;
  if (/^\.env\.(?:example|sample|template)$/i.test(base)) return true;
  if (/^\.github\/workflows\/[^/]+\.ya?ml$/i.test(relPath)) return true;
  return isScannable(relPath);
}

/**
 * Load real git repositories cloned into evals/repos/<dir>, preserving exact
 * commit SHAs, file counts, token counts, and repo URLs for reproducible evals.
 */
export function loadRealEvalRepos({
  reposDir = DEFAULT_REAL_REPOS_DIR,
  repoNames = null,
} = {}) {
  const selectedSpecs = repoNames?.length
    ? REAL_REPO_SPECS.filter(
        (s) =>
          repoNames.includes(s.repoName) ||
          repoNames.includes(s.repoId) ||
          repoNames.includes(s.dir),
      )
    : REAL_REPO_SPECS;

  return selectedSpecs.map((spec) => {
    const repoPath = path.join(reposDir, spec.dir);
    if (!fs.existsSync(repoPath)) {
      throw new Error(
        `Real eval repo missing at ${repoPath}. Clone ${spec.source} first.`,
      );
    }

    const commitSha = execFileSync(
      "git",
      ["-C", repoPath, "rev-parse", "HEAD"],
      {
        encoding: "utf8",
      },
    ).trim();

    const gitPaths = execFileSync("git", ["-C", repoPath, "ls-files"], {
      encoding: "utf8",
    })
      .trim()
      .split(/\r?\n/)
      .filter(Boolean);

    const files = [];
    let tokenCount = 0;

    for (const rel of gitPaths) {
      if (files.length >= INGEST_CAPS.maxFiles) break;
      if (!isRepoEvalEligibleFile(rel)) continue;

      const abs = path.join(repoPath, rel);
      let stat;
      try {
        stat = fs.statSync(abs);
      } catch {
        continue;
      }
      if (!stat.isFile() || stat.size > INGEST_CAPS.maxFileBytes) continue;

      const raw = fs.readFileSync(abs, "utf8");
      const { redacted } = redactSecrets(raw, rel);
      tokenCount += estimateTokens(redacted);
      files.push({
        path: rel.replace(/\\/g, "/"),
        language: extToLanguage(rel),
        sha: commitSha.slice(0, 12),
        content: redacted,
      });
    }

    return {
      repoId: spec.repoId,
      repoOwner: spec.repoOwner,
      repoName: spec.repoName,
      size: classifyRepoSizeByTokens(tokenCount),
      language: spec.language,
      projectType: spec.projectType,
      source: spec.source,
      localPath: repoPath,
      commitSha,
      fileCount: files.length,
      tokenCount,
      isRealRepo: true,
      commitData: null, // Full-README eval has no prior commit diff
      files,
    };
  });
}

export const EVAL_REPOS = [
  {
    repoId: "eval-small-js",
    repoOwner: "eval-org",
    repoName: "small-js-util",
    size: "small",
    language: "javascript",
    commitData: {
      message: "feat: add retry backoff utility",
      files: [
        {
          filename: "src/retry.js",
          status: "modified",
          additions: 14,
          deletions: 2,
        },
      ],
    },
    files: [
      {
        path: "package.json",
        language: "json",
        sha: "sha-pkg-1",
        content: JSON.stringify(
          {
            name: "small-js-util",
            version: "1.2.0",
            scripts: { test: "vitest run", lint: "eslint ." },
          },
          null,
          2,
        ),
      },
      {
        path: "src/retry.js",
        language: "javascript",
        sha: "sha-retry-1",
        content: [
          "export async function withRetry(fn, { attempts = 3, delayMs = 200 } = {}) {",
          "  let lastError;",
          "  for (let i = 0; i < attempts; i++) {",
          "    try { return await fn(); } catch (err) { lastError = err; }",
          "    await new Promise((r) => setTimeout(r, delayMs * (i + 1)));",
          "  }",
          "  throw lastError;",
          "}",
        ].join("\n"),
      },
      {
        path: "LICENSE",
        language: "text",
        sha: "sha-lic-1",
        content: "MIT License",
      },
    ],
  },
  {
    repoId: "eval-small-py",
    repoOwner: "eval-org",
    repoName: "small-py-script",
    size: "small",
    language: "python",
    commitData: {
      message: "feat: support CSV export flag",
      files: [
        { filename: "cli.py", status: "modified", additions: 10, deletions: 1 },
      ],
    },
    files: [
      {
        path: "pyproject.toml",
        language: "toml",
        sha: "sha-py-1",
        content:
          '[project]\nname = "small-py-script"\nversion = "0.4.0"\ndependencies = ["httpx"]',
      },
      {
        path: "cli.py",
        language: "python",
        sha: "sha-cli-1",
        content: [
          "import os",
          "import argparse",
          "API_ENDPOINT = os.getenv('METRICS_URL', 'http://localhost:8080')",
          "def main():",
          "    parser = argparse.ArgumentParser()",
          "    parser.add_argument('--csv', action='store_true')",
          "    args = parser.parse_args()",
          "    return args",
        ].join("\n"),
      },
    ],
  },
  {
    repoId: "eval-med-api",
    repoOwner: "eval-org",
    repoName: "medium-node-api",
    size: "medium",
    language: "javascript",
    commitData: {
      message: "feat: add /v1/orders endpoint with Redis cache",
      files: [
        { filename: "src/routes/orders.js", status: "added", additions: 25 },
      ],
    },
    files: [
      {
        path: "package.json",
        language: "json",
        sha: "sha-med-pkg",
        content: JSON.stringify(
          {
            name: "medium-node-api",
            scripts: { dev: "node src/server.js", test: "vitest run" },
            dependencies: { express: "^5.0.0", ioredis: "^5.4.0" },
          },
          null,
          2,
        ),
      },
      {
        path: ".env.example",
        language: "text",
        sha: "sha-med-env",
        content:
          "PORT=4000\nREDIS_URL=redis://localhost:6379\nJWT_SECRET=change-me\n",
      },
      {
        path: "src/server.js",
        language: "javascript",
        sha: "sha-med-srv",
        content: [
          'import express from "express";',
          'import ordersRouter from "./routes/orders.js";',
          "const app = express();",
          'app.use("/v1/orders", ordersRouter);',
          "const port = process.env.PORT || 4000;",
          "app.listen(port);",
        ].join("\n"),
      },
      {
        path: "src/routes/orders.js",
        language: "javascript",
        sha: "sha-med-ord",
        content: [
          'import { Router } from "express";',
          'import { getOrder } from "../services/orders.service.js";',
          "const router = Router();",
          'router.get("/:id", async (req, res) => res.json(await getOrder(req.params.id)));',
          "export default router;",
        ].join("\n"),
      },
      {
        path: "src/services/orders.service.js",
        language: "javascript",
        sha: "sha-med-svc",
        content: [
          'import IORedis from "ioredis";',
          "const redis = new IORedis(process.env.REDIS_URL);",
          "export async function getOrder(id) {",
          "  const cached = await redis.get(`order:${id}`);",
          "  return cached ? JSON.parse(cached) : { id, status: 'pending' };",
          "}",
        ].join("\n"),
      },
    ],
  },
  {
    repoId: "eval-med-react",
    repoOwner: "eval-org",
    repoName: "medium-react-app",
    size: "medium",
    language: "javascript",
    commitData: {
      message: "feat: add repository status badge widget",
      files: [
        {
          filename: "src/components/StatusBadge.jsx",
          status: "added",
          additions: 18,
        },
      ],
    },
    files: [
      {
        path: "package.json",
        language: "json",
        sha: "sha-react-pkg",
        content: JSON.stringify(
          {
            name: "medium-react-app",
            scripts: { dev: "vite", build: "vite build", test: "vitest run" },
            dependencies: { react: "^19.0.0", vite: "^6.0.0" },
          },
          null,
          2,
        ),
      },
      {
        path: ".env.example",
        language: "text",
        sha: "sha-react-env",
        content: "VITE_API_URL=http://localhost:4000\n",
      },
      {
        path: "src/App.jsx",
        language: "jsx",
        sha: "sha-react-app",
        content: [
          'import StatusBadge from "./components/StatusBadge.jsx";',
          "export default function App() {",
          '  return <main><StatusBadge status="ready" /></main>;',
          "}",
        ].join("\n"),
      },
      {
        path: "src/components/StatusBadge.jsx",
        language: "jsx",
        sha: "sha-react-badge",
        content: [
          "export default function StatusBadge({ status }) {",
          "  return <span data-status={status}>{status}</span>;",
          "}",
        ].join("\n"),
      },
    ],
  },
  {
    repoId: "eval-large-mono",
    repoOwner: "eval-org",
    repoName: "large-monorepo",
    size: "large",
    language: "mixed",
    commitData: {
      message: "feat: add Qdrant vector indexer and BullMQ worker",
      files: [
        {
          filename: "apps/worker/src/indexer.js",
          status: "added",
          additions: 40,
        },
      ],
    },
    files: [
      {
        path: "package.json",
        language: "json",
        sha: "sha-mono-pkg",
        content: JSON.stringify(
          {
            name: "large-monorepo",
            scripts: {
              dev: "pnpm -r dev",
              build: "pnpm -r build",
              test: "pnpm -r test",
            },
          },
          null,
          2,
        ),
      },
      {
        path: ".github/workflows/ci.yml",
        language: "yaml",
        sha: "sha-mono-ci",
        content:
          "name: CI\non: [push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n",
      },
      {
        path: "apps/api/src/index.js",
        language: "javascript",
        sha: "sha-mono-api",
        content: [
          'import express from "express";',
          'import { enqueueIndex } from "../../worker/src/queue.js";',
          "const app = express();",
          'app.post("/repos/:id/index", async (req, res) => {',
          "  await enqueueIndex(req.params.id);",
          "  res.status(202).json({ queued: true });",
          "});",
          "app.listen(process.env.API_PORT || 3000);",
        ].join("\n"),
      },
      {
        path: "apps/worker/src/queue.js",
        language: "javascript",
        sha: "sha-mono-q",
        content: [
          'import { Queue } from "bullmq";',
          'export const indexQueue = new Queue("index-jobs");',
          "export function enqueueIndex(repoId) {",
          '  return indexQueue.add("index", { repoId });',
          "}",
        ].join("\n"),
      },
      {
        path: "apps/worker/src/indexer.js",
        language: "javascript",
        sha: "sha-mono-idx",
        content: [
          'import { QdrantClient } from "@qdrant/js-client-rest";',
          "export async function indexRepository(repoId) {",
          "  const client = new QdrantClient({ url: process.env.QDRANT_URL });",
          "  return client.getCollections();",
          "}",
        ].join("\n"),
      },
      {
        path: ".env.example",
        language: "text",
        sha: "sha-mono-env",
        content: "API_PORT=3000\nQDRANT_URL=http://localhost:6333\n",
      },
    ],
  },
];
