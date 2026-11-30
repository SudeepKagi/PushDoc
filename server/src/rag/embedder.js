import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { redis as defaultRedis } from "../utils/redis.js";
import {
  openaiClient as defaultOpenAI,
  OPENAI_MODELS,
  EMBED_DIMENSIONS,
  estimateTokens,
} from "./openai.client.js";
import { INGEST_CAPS } from "./chunker.js";
import { BudgetExhaustedError } from "./budget.governor.js";
import { ragLog as log } from "../utils/logger.js";

const EMBED_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
const EMBED_BATCH_SIZE = 100;
const MAX_SINGLE_EMBED_CHARS = 24_000; // stays comfortably under 8192 embedding tokens

function cacheKeyFor(text) {
  const digest = createHash("sha256").update(text).digest("hex");
  return `embed:${OPENAI_MODELS.EMBED}:${EMBED_DIMENSIONS}:${digest}`;
}

function encodeVector(vec) {
  return Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength).toString(
    "base64",
  );
}

function decodeVector(base64) {
  const buf = Buffer.from(base64, "base64");
  const copy = new Uint8Array(buf).buffer;
  return new Float32Array(copy);
}

function truncateForEmbedding(text) {
  if (!text) return " ";
  return text.length > MAX_SINGLE_EMBED_CHARS
    ? text.slice(0, MAX_SINGLE_EMBED_CHARS)
    : text;
}

export function createEmbedder({
  openai = defaultOpenAI,
  redisClient = defaultRedis,
  diskCachePath = null,
} = {}) {
  let diskMap = null;

  function ensureDiskLoaded() {
    if (!diskCachePath) return null;
    if (diskMap !== null) return diskMap;
    diskMap = new Map();
    try {
      if (fs.existsSync(diskCachePath)) {
        const parsed = JSON.parse(fs.readFileSync(diskCachePath, "utf8"));
        if (parsed && typeof parsed === "object") {
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === "string") diskMap.set(k, v);
          }
        }
      }
    } catch {
      diskMap = new Map();
    }
    return diskMap;
  }

  function flushDiskCache() {
    if (!diskCachePath || !diskMap) return;
    if (process.env.DRY_RUN === "true" || process.env.FIXTURE_MODE === "true")
      return;
    fs.mkdirSync(path.dirname(diskCachePath), { recursive: true });
    fs.writeFileSync(
      diskCachePath,
      JSON.stringify(Object.fromEntries(diskMap.entries())),
      "utf8",
    );
  }

  async function getCachedVector(key) {
    const dMap = ensureDiskLoaded();
    if (dMap?.has(key)) {
      return decodeVector(dMap.get(key));
    }
    if (redisClient) {
      const cached = await redisClient.get(key);
      if (cached) {
        if (dMap) dMap.set(key, cached);
        return decodeVector(cached);
      }
    }
    return null;
  }

  async function setCachedVector(key, vec) {
    if (!vec) return;
    const encoded = encodeVector(vec);
    const dMap = ensureDiskLoaded();
    if (
      dMap &&
      process.env.DRY_RUN !== "true" &&
      process.env.FIXTURE_MODE !== "true"
    ) {
      dMap.set(key, encoded);
    }
    if (
      redisClient &&
      process.env.DRY_RUN !== "true" &&
      process.env.FIXTURE_MODE !== "true"
    ) {
      await redisClient.set(key, encoded, "EX", EMBED_CACHE_TTL_SECONDS);
    }
  }

  async function embedChunks(
    chunks,
    {
      runId = `ingest-${Date.now()}`,
      repoId = "global",
      maxTokensPerRepo = INGEST_CAPS.maxEmbedTokensPerRepo,
    } = {},
  ) {
    if (!Array.isArray(chunks) || chunks.length === 0) return [];

    const results = new Array(chunks.length);
    const uncached = [];
    let totalTokensSoFar = 0;

    for (let i = 0; i < chunks.length; i++) {
      const normalized = truncateForEmbedding(chunks[i].content);
      const tokenEstimate = Math.max(1, estimateTokens(normalized));
      totalTokensSoFar += tokenEstimate;

      if (totalTokensSoFar > maxTokensPerRepo) {
        throw new BudgetExhaustedError("EMBED_TOKEN_CAP", {
          repoId,
          totalTokensSoFar,
          maxTokensPerRepo,
        });
      }

      const key = cacheKeyFor(normalized);
      const cachedVec = await getCachedVector(key);
      if (cachedVec) {
        results[i] = cachedVec;
      } else {
        uncached.push({ index: i, text: normalized, cacheKey: key });
      }
    }

    let diskDirty = false;
    for (let start = 0; start < uncached.length; start += EMBED_BATCH_SIZE) {
      const batch = uncached.slice(start, start + EMBED_BATCH_SIZE);
      const res = await openai.embed({
        texts: batch.map((b) => b.text),
        callerLabel: "ingest-embed",
        runId,
        repoId,
      });
      const vectors = res.vectors || [];

      for (let j = 0; j < batch.length; j++) {
        const vec = vectors[j];
        results[batch[j].index] = vec;
        if (vec && !res.dryRun && !res.fixture) {
          await setCachedVector(batch[j].cacheKey, vec);
          diskDirty = true;
        }
      }
    }

    if (diskDirty) flushDiskCache();

    log.debug("Embedded chunks", {
      repoId,
      total: chunks.length,
      cacheHits: chunks.length - uncached.length,
      apiCalls: Math.ceil(uncached.length / EMBED_BATCH_SIZE),
    });

    return results;
  }

  async function embedQuery(
    text,
    { runId = `query-${Date.now()}`, repoId = "global" } = {},
  ) {
    const normalized = truncateForEmbedding(text);
    const key = cacheKeyFor(normalized);

    const cachedVec = await getCachedVector(key);
    if (cachedVec) {
      return cachedVec;
    }

    const res = await openai.embed({
      texts: [normalized],
      callerLabel: "query-embed",
      runId,
      repoId,
    });

    const vec = res.vectors?.[0];
    if (vec && !res.dryRun && !res.fixture) {
      await setCachedVector(key, vec);
      flushDiskCache();
    }

    return vec;
  }

  return { embedChunks, embedQuery };
}

export const embedder = createEmbedder();
