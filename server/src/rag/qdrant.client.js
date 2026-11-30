import { QdrantClient } from "@qdrant/js-client-rest";
import { chunkIdToUuid } from "./chunker.js";
import { EMBED_DIMENSIONS } from "./openai.client.js";
import { ragLog as log } from "../utils/logger.js";

const UPSERT_BATCH_SIZE = 100;
const PAYLOAD_INDEX_FIELDS = [
  "filePath",
  "language",
  "chunkType",
  "sha",
  "chunkId",
];

export function collectionNameForRepo(repoId) {
  const normalized = String(repoId ?? "").trim();
  if (!/^[A-Za-z0-9_-]+$/.test(normalized)) {
    throw new Error(`Invalid repoId for Qdrant collection: "${repoId}"`);
  }
  return `repo-${normalized}`;
}

function buildDefaultSdkClient() {
  const url = process.env.QDRANT_URL?.trim();
  if (!url) return null;

  const parsed = new URL(url);
  const port = parsed.port
    ? Number(parsed.port)
    : parsed.protocol === "https:"
      ? null
      : 6333;

  return new QdrantClient({
    url,
    port,
    apiKey: process.env.QDRANT_API_KEY?.trim() || undefined,
    checkCompatibility: false,
  });
}

export function createQdrantService({ sdkClient = null } = {}) {
  let cachedClient = sdkClient;

  function getClient() {
    if (cachedClient) return cachedClient;
    cachedClient = buildDefaultSdkClient();
    if (!cachedClient) {
      throw new Error("QDRANT_URL is not configured");
    }
    return cachedClient;
  }

  async function ensureCollection(repoId) {
    const client = getClient();
    const collection = collectionNameForRepo(repoId);
    const { exists } = await client.collectionExists(collection);

    if (!exists) {
      await client.createCollection(collection, {
        vectors: {
          size: EMBED_DIMENSIONS,
          distance: "Cosine",
        },
        hnsw_config: {
          m: 16,
          ef_construct: 100,
        },
      });

      for (const fieldName of PAYLOAD_INDEX_FIELDS) {
        await client.createPayloadIndex(collection, {
          wait: true,
          field_name: fieldName,
          field_schema: "keyword",
        });
      }

      log.info("Created Qdrant collection", { repoId, collection });
    }

    return collection;
  }

  async function upsertChunks(repoId, chunks, vectors) {
    if (!Array.isArray(chunks) || chunks.length === 0) return;
    if (!Array.isArray(vectors) || vectors.length !== chunks.length) {
      throw new Error(
        "upsertChunks requires equal-length chunks and vectors arrays",
      );
    }

    const client = getClient();
    const collection = await ensureCollection(repoId);

    for (let start = 0; start < chunks.length; start += UPSERT_BATCH_SIZE) {
      const slice = chunks.slice(start, start + UPSERT_BATCH_SIZE);
      const points = slice.map((chunk, offset) => {
        const vec = vectors[start + offset];
        return {
          id: chunkIdToUuid(chunk.chunkId),
          vector: Array.from(vec),
          payload: {
            chunkId: chunk.chunkId,
            repoId: String(repoId),
            filePath: chunk.filePath,
            startLine: chunk.startLine,
            endLine: chunk.endLine,
            chunkType: chunk.chunkType,
            symbols: chunk.symbols ?? [],
            language: chunk.language ?? "",
            sha: chunk.sha ?? "",
          },
        };
      });

      await client.upsert(collection, { wait: true, points });
    }
  }

  async function deleteByFile(repoId, filePaths) {
    if (!Array.isArray(filePaths) || filePaths.length === 0) return;
    const client = getClient();
    const collection = collectionNameForRepo(repoId);
    const { exists } = await client.collectionExists(collection);
    if (!exists) return;

    await client.delete(collection, {
      wait: true,
      filter: {
        must: [
          {
            key: "filePath",
            match: { any: filePaths },
          },
        ],
      },
    });
  }

  async function deleteCollection(repoId) {
    const client = getClient();
    const collection = collectionNameForRepo(repoId);
    const { exists } = await client.collectionExists(collection);
    if (!exists) return false;

    await client.deleteCollection(collection);
    log.info("Deleted Qdrant collection", { repoId, collection });
    return true;
  }

  async function vectorSearch(repoId, queryVector, { topK = 20, filter } = {}) {
    if (!queryVector || queryVector.length === 0) return [];
    const client = getClient();
    const collection = collectionNameForRepo(repoId);
    const { exists } = await client.collectionExists(collection);
    if (!exists) return [];

    const response = await client.query(collection, {
      query: Array.from(queryVector),
      limit: topK,
      with_payload: true,
      filter,
    });

    const points =
      response?.points ?? (Array.isArray(response) ? response : []);
    return points
      .filter((pt) => pt.payload?.chunkId)
      .map((pt) => ({
        chunkId: pt.payload.chunkId,
        score: pt.score ?? 0,
        filePath: pt.payload.filePath,
        payload: pt.payload,
      }));
  }

  return {
    ensureCollection,
    upsertChunks,
    deleteByFile,
    deleteCollection,
    vectorSearch,
  };
}

export const qdrantService = createQdrantService();
