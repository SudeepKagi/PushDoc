import { redis as defaultRedis } from "../utils/redis.js";
import RepoChunk from "../schema/repoChunk.schema.js";

const BM25_K1 = 1.5;
const BM25_B = 0.75;
const BM25_CACHE_TTL_SECONDS = 24 * 60 * 60;

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "into",
  "return",
  "const",
  "let",
  "var",
  "function",
  "export",
  "import",
  "async",
  "await",
  "true",
  "false",
  "null",
  "undefined",
]);

export function bm25CacheKey(repoId) {
  return `bm25:idx:${String(repoId)}`;
}

/**
 * Code-aware tokenizer: splits identifiers (camelCase, snake_case, paths)
 * while also keeping whole identifier tokens for exact matching.
 */
export function tokenizeCode(text) {
  if (!text || typeof text !== "string") return [];

  const tokens = [];
  const rawMatches = text.match(/[A-Za-z_][A-Za-z0-9_]{1,}|[0-9]{2,}/g) || [];

  for (const raw of rawMatches) {
    const lower = raw.toLowerCase();
    if (STOP_WORDS.has(lower)) continue;
    tokens.push(lower);

    // Also emit sub-tokens from camelCase / snake_case
    const parts = raw
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .split(/[_\s]+/)
      .map((p) => p.toLowerCase())
      .filter((p) => p.length >= 2 && !STOP_WORDS.has(p));

    if (parts.length > 1) {
      for (const part of parts) {
        tokens.push(part);
      }
    }
  }

  return tokens;
}

export class BM25Index {
  constructor(docs = [], precomputed = null) {
    if (precomputed) {
      this.docCount = precomputed.docCount;
      this.avgDocLen = precomputed.avgDocLen;
      this.docMeta = precomputed.docMeta;
      this.df = precomputed.df;
      this.docTermFreqs = precomputed.docTermFreqs;
      return;
    }

    this.docCount = docs.length;
    this.docMeta = [];
    this.df = {};
    this.docTermFreqs = [];
    let totalLength = 0;

    for (const doc of docs) {
      const symbolText = Array.isArray(doc.symbols)
        ? doc.symbols.join(" ")
        : "";
      const combined = `${doc.filePath || ""} ${symbolText} ${doc.content || ""}`;
      const tokens = tokenizeCode(combined);
      const tf = {};

      for (const token of tokens) {
        tf[token] = (tf[token] || 0) + 1;
      }

      for (const term of Object.keys(tf)) {
        this.df[term] = (this.df[term] || 0) + 1;
      }

      totalLength += tokens.length;
      this.docMeta.push({
        chunkId: doc.chunkId,
        filePath: doc.filePath,
        len: tokens.length,
      });
      this.docTermFreqs.push(tf);
    }

    this.avgDocLen = this.docCount > 0 ? totalLength / this.docCount : 0;
  }

  toJSON() {
    return {
      docCount: this.docCount,
      avgDocLen: this.avgDocLen,
      docMeta: this.docMeta,
      df: this.df,
      docTermFreqs: this.docTermFreqs,
    };
  }

  static fromJSON(data) {
    return new BM25Index([], data);
  }

  search(query, topK = 20) {
    if (this.docCount === 0 || !query) return [];
    const queryTerms = [...new Set(tokenizeCode(query))];
    if (queryTerms.length === 0) return [];

    const scored = [];
    const N = this.docCount;
    const avgdl = this.avgDocLen || 1;

    for (let i = 0; i < N; i++) {
      const meta = this.docMeta[i];
      const tfMap = this.docTermFreqs[i];
      let score = 0;

      for (const term of queryTerms) {
        const tf = tfMap[term];
        if (!tf) continue;
        const df = this.df[term] || 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        const denom = tf + BM25_K1 * (1 - BM25_B + BM25_B * (meta.len / avgdl));
        score += idf * ((tf * (BM25_K1 + 1)) / denom);
      }

      if (score > 0) {
        scored.push({
          chunkId: meta.chunkId,
          filePath: meta.filePath,
          score,
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }
}

export async function buildBm25Index(
  repoId,
  { ChunkModel = RepoChunk, redisClient = defaultRedis } = {},
) {
  const id = String(repoId);
  const docs = await ChunkModel.find(
    { repoId: id },
    { chunkId: 1, filePath: 1, content: 1, symbols: 1 },
  ).lean();

  const index = new BM25Index(docs);

  if (redisClient && docs.length > 0) {
    await redisClient.set(
      bm25CacheKey(id),
      JSON.stringify(index.toJSON()),
      "EX",
      BM25_CACHE_TTL_SECONDS,
    );
  }

  return index;
}

export async function getOrBuildBm25Index(
  repoId,
  { ChunkModel = RepoChunk, redisClient = defaultRedis } = {},
) {
  const id = String(repoId);
  if (redisClient) {
    const cached = await redisClient.get(bm25CacheKey(id));
    if (cached) {
      return BM25Index.fromJSON(JSON.parse(cached));
    }
  }
  return buildBm25Index(id, { ChunkModel, redisClient });
}

export async function searchBm25(
  repoId,
  query,
  { topK = 20, ChunkModel = RepoChunk, redisClient = defaultRedis } = {},
) {
  const index = await getOrBuildBm25Index(repoId, { ChunkModel, redisClient });
  return index.search(query, topK);
}

export async function invalidateBm25Cache(
  repoId,
  { redisClient = defaultRedis } = {},
) {
  if (!redisClient) return;
  await redisClient.del(bm25CacheKey(repoId));
}
