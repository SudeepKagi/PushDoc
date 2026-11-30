import { pathToFileURL } from "node:url";
import { Worker } from "bullmq";
import { ingestConnection as connection } from "../utils/redis.js";
import User from "../schema/user.schema.js";
import ActiveRepo from "../schema/activeRepo.js";
import RepoChunk from "../schema/repoChunk.schema.js";
import { decrypt } from "../utils/crypto.js";
import {
  getRepoTree,
  getFileContent,
  getFileLanguage,
} from "../services/github.service.js";
import {
  isScannable,
  isIgnoredPath,
  isLockfile,
  basenameOf,
  CURATED_PRIORITIES,
} from "../utils/scan.filters.js";
import { shouldSkipFile, redactSecrets } from "../rag/secret.scanner.js";
import { chunkFile, INGEST_CAPS } from "../rag/chunker.js";
import { embedder } from "../rag/embedder.js";
import { qdrantService, collectionNameForRepo } from "../rag/qdrant.client.js";
import {
  extractImports,
  buildDefsForFile,
  replaceFileGraphData,
  clearRepoGraphData,
} from "../rag/symbol.graph.js";
import { invalidateBm25Cache } from "../rag/bm25.js";
import { enqueueFullIngest } from "./ingest.queue.js";
import { ragLog as log } from "../utils/logger.js";

const FETCH_CONCURRENCY = 6;
const FULL_REINGEST_DRIFT_RATIO = 0.4;

function isCandidateIngestFile(item) {
  if (item.type !== "blob") return false;
  if (shouldSkipFile(item.path)) return false;
  if (isIgnoredPath(item.path) || isLockfile(item.path)) return false;
  if (CURATED_PRIORITIES[basenameOf(item.path)] !== undefined) return true;
  return isScannable(item.path);
}

async function mapWithConcurrency(items, concurrency, workerFn) {
  const results = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await workerFn(items[idx], idx);
    }
  }

  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => next(),
  );
  await Promise.all(runners);
  return results;
}

function buildFilesAndChunks({ repoId, filesData }) {
  const repoFileSet = new Set(filesData.map((f) => f.path));
  const allChunks = [];
  const allEdges = [];
  const allDefs = [];
  let indexedFileCount = 0;

  for (const file of filesData) {
    if (!file) continue;
    const { redacted, hits, hasSecrets } = redactSecrets(
      file.content,
      file.path,
    );
    if (hasSecrets) {
      log.warn("Secrets redacted before indexing; skipping chunk embedding", {
        repoId,
        filePath: file.path,
        patterns: hits.map((h) => h.name),
      });
      continue;
    }

    const language = getFileLanguage(file.path);
    const chunks = chunkFile({
      filePath: file.path,
      content: redacted,
      language,
      sha: file.sha,
      repoId,
    });

    if (chunks.length > 0) {
      indexedFileCount += 1;
      for (const chunk of chunks) {
        if (allChunks.length >= INGEST_CAPS.maxChunksPerRepo) break;
        allChunks.push(chunk);
      }
    }

    allEdges.push(
      ...extractImports(redacted, file.path, language, repoFileSet),
    );
    allDefs.push(
      buildDefsForFile({ filePath: file.path, content: redacted, language }),
    );
  }

  return {
    chunks: allChunks,
    edges: allEdges,
    defs: allDefs,
    indexedFileCount,
    repoFileSet,
  };
}

export async function runFullIngest(jobData) {
  const { userId, repoId, repoName, repoFullName, repoOwner, defaultBranch } =
    jobData;
  const normalizedRepoId = String(repoId);

  const activeRepo = await ActiveRepo.findOne({ userId, repoId, active: true });
  if (!activeRepo) {
    log.warn("Full ingest skipped — active repository not found", { repoId });
    return { skipped: true, reason: "Active repository not found" };
  }

  await ActiveRepo.updateOne(
    { _id: activeRepo._id },
    { $set: { ingestStatus: "ingesting" } },
  );

  try {
    const user = await User.findById(userId);
    if (!user?.githubAccessToken) {
      throw new Error("GitHub access token not found for user");
    }

    const accessToken = decrypt(user.githubAccessToken);
    const treeData = await getRepoTree(
      accessToken,
      repoOwner,
      repoName,
      defaultBranch,
    );

    const scannableBlobs = (treeData.tree || []).filter(isCandidateIngestFile);
    const cappedBlobs = scannableBlobs.slice(0, INGEST_CAPS.maxFiles);

    if (scannableBlobs.length > INGEST_CAPS.maxFiles) {
      log.warn("Repository file count capped for ingest", {
        repo: repoFullName,
        total: scannableBlobs.length,
        cap: INGEST_CAPS.maxFiles,
      });
    }

    const fetched = await mapWithConcurrency(
      cappedBlobs,
      FETCH_CONCURRENCY,
      async (blob) => {
        if (blob.size && blob.size > INGEST_CAPS.maxFileBytes) return null;
        try {
          return await getFileContent(
            accessToken,
            repoOwner,
            repoName,
            blob.path,
            defaultBranch,
          );
        } catch (err) {
          log.warn("Skipping unreadable file during ingest", {
            repo: repoFullName,
            path: blob.path,
            detail: err.message,
          });
          return null;
        }
      },
    );

    const filesData = fetched.filter(Boolean);
    const { chunks, edges, defs, indexedFileCount } = buildFilesAndChunks({
      repoId: normalizedRepoId,
      filesData,
    });

    const collection = await qdrantService.ensureCollection(normalizedRepoId);

    // Clear stale chunks in Mongo + Qdrant before writing full snapshot
    await Promise.all([
      RepoChunk.deleteMany({ repoId: normalizedRepoId }),
      clearRepoGraphData(normalizedRepoId),
    ]);

    if (chunks.length > 0) {
      const vectors = await embedder.embedChunks(chunks, {
        repoId: normalizedRepoId,
        runId: `ingest-${normalizedRepoId}-${Date.now()}`,
      });

      await qdrantService.upsertChunks(normalizedRepoId, chunks, vectors);

      const BATCH = 500;
      for (let i = 0; i < chunks.length; i += BATCH) {
        const slice = chunks.slice(i, i + BATCH);
        await RepoChunk.bulkWrite(
          slice.map((chunk) => ({
            updateOne: {
              filter: { chunkId: chunk.chunkId },
              update: { $set: chunk },
              upsert: true,
            },
          })),
        );
      }
    }

    await replaceFileGraphData({
      repoId: normalizedRepoId,
      filePaths: [],
      edges,
      defs,
    });

    await invalidateBm25Cache(normalizedRepoId);

    const totalBlobs = Math.max(1, scannableBlobs.length);
    const contextRichnessScore = Math.min(
      100,
      Math.round((indexedFileCount / totalBlobs) * 100),
    );

    await ActiveRepo.updateOne(
      { _id: activeRepo._id },
      {
        $set: {
          ingestStatus: "ready",
          ingestSha: treeData.sha,
          qdrantCollection: collectionNameForRepo(normalizedRepoId),
          contextRichnessScore,
          lastIngestedAt: new Date(),
        },
      },
    );

    log.info("Full repository ingest completed", {
      repo: repoFullName,
      collection,
      indexedFiles: indexedFileCount,
      chunks: chunks.length,
      edges: edges.length,
      contextRichnessScore,
    });

    return {
      repoId: normalizedRepoId,
      indexedFiles: indexedFileCount,
      chunks: chunks.length,
      edges: edges.length,
      contextRichnessScore,
    };
  } catch (error) {
    await ActiveRepo.updateOne(
      { _id: activeRepo._id },
      { $set: { ingestStatus: "failed" } },
    );
    log.error("Full repository ingest failed", {
      repo: repoFullName,
      detail: error.message,
    });
    throw error;
  }
}

/**
 * Incrementally re-index changed files from a push commit.
 * Triggers full re-ingest if >40% of indexed files changed.
 */
export async function runIncrementalIngest({
  userId,
  repoId,
  repoName,
  repoFullName,
  repoOwner,
  defaultBranch,
  accessToken,
  commitFiles = [],
  commitSha,
}) {
  const normalizedRepoId = String(repoId);
  const existingIndexedFiles = await RepoChunk.distinct("filePath", {
    repoId: normalizedRepoId,
  });

  const changedPaths = commitFiles.map((f) => f.filename).filter(Boolean);
  if (
    existingIndexedFiles.length > 0 &&
    changedPaths.length / existingIndexedFiles.length >
      FULL_REINGEST_DRIFT_RATIO
  ) {
    log.info("Repository drift >40% — scheduling full re-ingest", {
      repo: repoFullName,
      changed: changedPaths.length,
      indexed: existingIndexedFiles.length,
    });
    await enqueueFullIngest({
      userId,
      repoId,
      repoName,
      repoFullName,
      repoOwner,
      defaultBranch,
      reason: "drift",
    });
    return { mode: "full-queued", changed: changedPaths.length };
  }

  const removedPaths = commitFiles
    .filter((f) => f.status === "removed" || f.status === "renamed")
    .flatMap((f) => [f.filename, f.previous_filename].filter(Boolean));

  const upsertPaths = commitFiles
    .filter(
      (f) =>
        (f.status === "added" ||
          f.status === "modified" ||
          f.status === "renamed") &&
        !shouldSkipFile(f.filename) &&
        isScannable(f.filename),
    )
    .map((f) => f.filename);

  const affectedPaths = [...new Set([...removedPaths, ...upsertPaths])];
  if (affectedPaths.length === 0) {
    return { mode: "incremental", updatedFiles: 0, chunks: 0 };
  }

  await Promise.all([
    qdrantService.deleteByFile(normalizedRepoId, affectedPaths),
    RepoChunk.deleteMany({
      repoId: normalizedRepoId,
      filePath: { $in: affectedPaths },
    }),
  ]);

  const fetched = await mapWithConcurrency(
    upsertPaths,
    FETCH_CONCURRENCY,
    async (filePath) => {
      try {
        return await getFileContent(
          accessToken,
          repoOwner,
          repoName,
          filePath,
          defaultBranch,
        );
      } catch (err) {
        log.warn("Incremental ingest could not fetch file", {
          repo: repoFullName,
          filePath,
          detail: err.message,
        });
        return null;
      }
    },
  );

  const filesData = fetched.filter(Boolean);
  const knownFiles = new Set([...existingIndexedFiles, ...upsertPaths]);
  const allChunks = [];
  const allEdges = [];
  const allDefs = [];

  for (const file of filesData) {
    const { redacted, hasSecrets } = redactSecrets(file.content, file.path);
    if (hasSecrets) continue;
    const language = getFileLanguage(file.path);
    allChunks.push(
      ...chunkFile({
        filePath: file.path,
        content: redacted,
        language,
        sha: file.sha,
        repoId: normalizedRepoId,
      }),
    );
    allEdges.push(...extractImports(redacted, file.path, language, knownFiles));
    allDefs.push(
      buildDefsForFile({ filePath: file.path, content: redacted, language }),
    );
  }

  if (allChunks.length > 0) {
    const vectors = await embedder.embedChunks(allChunks, {
      repoId: normalizedRepoId,
      runId: `inc-${normalizedRepoId}-${(commitSha || "").slice(0, 7)}`,
    });
    await qdrantService.upsertChunks(normalizedRepoId, allChunks, vectors);
    await RepoChunk.bulkWrite(
      allChunks.map((chunk) => ({
        updateOne: {
          filter: { chunkId: chunk.chunkId },
          update: { $set: chunk },
          upsert: true,
        },
      })),
    );
  }

  await replaceFileGraphData({
    repoId: normalizedRepoId,
    filePaths: affectedPaths,
    edges: allEdges,
    defs: allDefs,
  });

  await invalidateBm25Cache(normalizedRepoId);

  if (commitSha) {
    await ActiveRepo.updateOne(
      { repoId, active: true },
      { $set: { ingestSha: commitSha, lastIngestedAt: new Date() } },
    );
  }

  return {
    mode: "incremental",
    updatedFiles: filesData.length,
    chunks: allChunks.length,
  };
}

let activeWorker = null;

export function startIngestWorker() {
  if (activeWorker) return activeWorker;

  activeWorker = new Worker(
    "ingest-jobs",
    async (job) => {
      if (job.name === "full-ingest" || job.data?.ingestType === "full") {
        return runFullIngest(job.data);
      }
      return null;
    },
    {
      connection,
      concurrency: 2,
      lockDuration: 600_000,
      removeOnComplete: { count: 50 },
      removeOnFail: { count: 25 },
    },
  );

  activeWorker.on("failed", (job, err) => {
    log.error("Ingest job failed", {
      jobId: job?.id,
      repoId: job?.data?.repoId,
      detail: err?.message,
    });
  });

  log.info("Ingest worker started", { concurrency: 2 });
  return activeWorker;
}

export async function stopIngestWorker() {
  if (!activeWorker) return;
  await activeWorker.close();
  activeWorker = null;
}

// Allow running as a standalone worker process (`node src/jobs/ingest.worker.js`)
const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  await import("dotenv/config");
  const { connectDB } = await import("../db/connectDB.js");
  const { closeAllRedisConnections } = await import("../utils/redis.js");
  await connectDB();
  startIngestWorker();

  const shutdown = async () => {
    await stopIngestWorker();
    await closeAllRedisConnections();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
