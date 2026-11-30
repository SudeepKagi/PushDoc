import RepoChunk from "../schema/repoChunk.schema.js";
import SymbolEdge from "../schema/symbolEdge.schema.js";
import { embedder as defaultEmbedder } from "./embedder.js";
import { qdrantService as defaultQdrant } from "./qdrant.client.js";
import { searchBm25 as defaultSearchBm25 } from "./bm25.js";
import {
  getOneHopNeighbors as defaultGetNeighbors,
  rankFilesByInDegree,
} from "./symbol.graph.js";
import { ragLog as log } from "../utils/logger.js";

const RRF_K = 60;

export const README_SECTION_QUERIES = [
  {
    section: "overview",
    minQuotaTokens: 1500,
    query:
      "project overview purpose summary architecture main domain features core module",
  },
  {
    section: "installRun",
    minQuotaTokens: 1500,
    query:
      "package.json scripts install build dev start test pyproject.toml requirements Dockerfile",
  },
  {
    section: "architecture",
    minQuotaTokens: 2000,
    query:
      "architecture modules services workers queue pipeline server index entry point imports",
  },
  {
    section: "configEnv",
    minQuotaTokens: 1500,
    query:
      "configuration environment variables env dotenv process.env os.getenv settings defaults",
  },
  {
    section: "apiRoutes",
    minQuotaTokens: 1500,
    query:
      "api routes router endpoints express app get post put delete controller handler",
  },
];

export const MANIFEST_FILE_RE =
  /(^|\/)(package\.json|pyproject\.toml|requirements\.txt|setup\.py|Makefile|go\.mod|Cargo\.toml|pom\.xml|\.env\.example|\.env\.sample|\.env\.template|Dockerfile(?:\.[^/]+)?|docker-compose(?:\.[^/]+)?\.ya?ml|pnpm-workspace\.ya?ml|\.github\/workflows\/[^/]+\.ya?ml)$/i;

export const ENTRYPOINT_FILE_RE =
  /(^|\/)(index|main|server|app|cli|worker|queue|indexer|cli)\.[jt]sx?$|^cli\.py$|^app\.py$|^main\.py$/i;

export function identifyAnchorFiles({
  filePaths = [],
  manifestFiles = {},
  symbolEdges = [],
}) {
  const uniquePaths = [
    ...new Set(
      filePaths.map((p) => String(p || "").replace(/\\/g, "/")).filter(Boolean),
    ),
  ];
  const manifests = uniquePaths.filter((p) => MANIFEST_FILE_RE.test(p));

  const pkgTargets = new Set();
  for (const [pkgPath, raw] of Object.entries(manifestFiles || {})) {
    if (!pkgPath.toLowerCase().endsWith("package.json") || !raw) continue;
    try {
      const parsed = JSON.parse(raw);
      const pkgDir = pkgPath.includes("/")
        ? pkgPath.slice(0, pkgPath.lastIndexOf("/"))
        : "";
      const resolveRel = (rel) => {
        if (typeof rel !== "string") return;
        const clean = rel.replace(/^\.\//, "");
        pkgTargets.add(pkgDir ? `${pkgDir}/${clean}` : clean);
      };
      if (parsed.main) resolveRel(parsed.main);
      if (parsed.module) resolveRel(parsed.module);
      if (typeof parsed.bin === "string") resolveRel(parsed.bin);
      else if (parsed.bin && typeof parsed.bin === "object") {
        Object.values(parsed.bin).forEach(resolveRel);
      }
      if (parsed.scripts && typeof parsed.scripts === "object") {
        for (const cmd of Object.values(parsed.scripts)) {
          const m = String(cmd).match(
            /\b(?:node|tsx|ts-node|python|nodemon)\s+([A-Za-z0-9_./-]+\.[a-z]+)/i,
          );
          if (m) resolveRel(m[1]);
        }
      }
    } catch {
      // Ignore partial or malformed package.json text
    }
  }

  const entryPoints = uniquePaths.filter(
    (p) =>
      !MANIFEST_FILE_RE.test(p) &&
      (ENTRYPOINT_FILE_RE.test(p) || pkgTargets.has(p)),
  );
  const centralRanked = rankFilesByInDegree(symbolEdges, 6).filter(
    (c) => !MANIFEST_FILE_RE.test(c.filePath),
  );

  return {
    manifests,
    entryPoints,
    centralRanked,
    allAnchorPaths: [
      ...new Set([
        ...manifests,
        ...entryPoints,
        ...centralRanked.map((c) => c.filePath),
      ]),
    ],
  };
}

export function extractIdentifiers(text) {
  if (!text || typeof text !== "string") return [];
  const matches = text.match(/\b[A-Za-z_][A-Za-z0-9_]{3,}\b/g) || [];
  const unique = [];
  const seen = new Set();

  for (const token of matches) {
    if (seen.has(token)) continue;
    seen.add(token);
    unique.push(token);
    if (unique.length >= 60) break;
  }

  return unique;
}

export function buildRetrievalQuery(commitData = {}, changedFiles = []) {
  const parts = [];

  if (commitData?.message) {
    parts.push(commitData.message);
  }

  const fileList =
    changedFiles.length > 0 ? changedFiles : commitData?.files || [];

  for (const file of fileList) {
    const filePath = file.path || file.filename;
    if (filePath) {
      parts.push(filePath);
      parts.push(filePath.split("/").pop());
    }
    const snippet = file.patch || file.content || "";
    if (snippet) {
      parts.push(...extractIdentifiers(snippet.slice(0, 4000)));
    }
  }

  return (
    parts.filter(Boolean).join(" ").trim() ||
    "project architecture installation usage api"
  );
}

/**
 * Parameter-free Reciprocal Rank Fusion over multiple ranked result lists.
 */
export function reciprocalRankFusion(resultLists, k = RRF_K) {
  const scores = new Map();
  const meta = new Map();

  for (const list of resultLists) {
    if (!Array.isArray(list)) continue;
    list.forEach((item, rank) => {
      if (!item?.chunkId) return;
      const prev = scores.get(item.chunkId) ?? 0;
      scores.set(item.chunkId, prev + 1 / (k + rank + 1));
      if (!meta.has(item.chunkId)) {
        meta.set(item.chunkId, { filePath: item.filePath });
      }
    });
  }

  return [...scores.entries()]
    .sort(([, a], [, b]) => b - a)
    .map(([chunkId, rrfScore]) => ({
      chunkId,
      filePath: meta.get(chunkId)?.filePath,
      rrfScore,
    }));
}

export function createRetriever({
  embedder = defaultEmbedder,
  qdrant = defaultQdrant,
  searchBm25 = defaultSearchBm25,
  getOneHopNeighbors = defaultGetNeighbors,
  ChunkModel = RepoChunk,
  EdgeModel = SymbolEdge,
} = {}) {
  async function semanticSearch(repoId, queryText, { topK = 20, runId } = {}) {
    if (!embedder || !qdrant || typeof embedder.embedQuery !== "function") {
      return [];
    }
    try {
      const queryVec = await embedder.embedQuery(queryText, { repoId, runId });
      const isVector = Array.isArray(queryVec) || ArrayBuffer.isView(queryVec);
      if (!isVector || queryVec.length === 0) return [];
      return await qdrant.vectorSearch(repoId, Array.from(queryVec), { topK });
    } catch (error) {
      log.warn(
        "Semantic search failed — continuing with lexical/graph results",
        {
          repoId,
          detail: error.message,
        },
      );
      return [];
    }
  }

  async function keywordSearch(repoId, queryText, { topK = 20 } = {}) {
    try {
      return await searchBm25(repoId, queryText, { topK, ChunkModel });
    } catch (error) {
      log.warn("BM25 search failed — continuing", {
        repoId,
        detail: error.message,
      });
      return [];
    }
  }

  async function exactSearch(repoId, filePaths) {
    if (!Array.isArray(filePaths) || filePaths.length === 0) return [];
    return ChunkModel.find({
      repoId: String(repoId),
      filePath: { $in: filePaths },
    })
      .sort({ filePath: 1, startLine: 1 })
      .lean();
  }

  async function graphSearch(repoId, filePaths) {
    if (!Array.isArray(filePaths) || filePaths.length === 0) {
      return {
        chunks: [],
        neighbors: { consumers: [], dependencies: [], allNeighbors: [] },
      };
    }
    const neighbors = await getOneHopNeighbors(repoId, filePaths, {
      EdgeModel,
    });
    if (neighbors.allNeighbors.length === 0) {
      return { chunks: [], neighbors };
    }
    const chunks = await ChunkModel.find({
      repoId: String(repoId),
      filePath: { $in: neighbors.allNeighbors },
    })
      .sort({ filePath: 1, startLine: 1 })
      .lean();
    return { chunks, neighbors };
  }

  async function retrieveHybrid({
    repoId,
    queryText,
    changedFilePaths = [],
    topK = 20,
    runId,
  }) {
    const [semanticHits, bm25Hits, exactChunks, graphResult] =
      await Promise.all([
        semanticSearch(repoId, queryText, { topK, runId }),
        keywordSearch(repoId, queryText, { topK }),
        exactSearch(repoId, changedFilePaths),
        graphSearch(repoId, changedFilePaths),
      ]);

    const fusedRanking = reciprocalRankFusion([semanticHits, bm25Hits]);

    return {
      semanticHits,
      bm25Hits,
      exactChunks,
      graphChunks: graphResult.chunks,
      neighbors: graphResult.neighbors,
      fusedRanking,
    };
  }

  async function retrieveSectionAware({
    repoId,
    sectionQueries = README_SECTION_QUERIES,
    changedFilePaths = [],
    anchorFilePaths = [],
    topK = 20,
    runId,
  }) {
    const seedPaths = [...new Set([...changedFilePaths, ...anchorFilePaths])];
    const [sectionResults, exactChunks, graphResult] = await Promise.all([
      Promise.all(
        sectionQueries.map(async (sec) => {
          const [semanticHits, bm25Hits] = await Promise.all([
            semanticSearch(repoId, sec.query, { topK, runId }),
            keywordSearch(repoId, sec.query, { topK }),
          ]);
          const ranking = reciprocalRankFusion([semanticHits, bm25Hits]);
          const bm25Map = new Map(
            bm25Hits.map((h) => [h.chunkId, h.score || 0]),
          );
          const semanticMap = new Map(
            semanticHits.map((h) => [h.chunkId, h.score || 0]),
          );
          return {
            section: sec.section,
            query: sec.query,
            minQuotaTokens: sec.minQuotaTokens || 1500,
            semanticHits,
            bm25Hits,
            ranking: ranking.map((item) => ({
              ...item,
              section: sec.section,
              bm25Score: bm25Map.get(item.chunkId) || 0,
              semanticScore: semanticMap.get(item.chunkId) || 0,
            })),
          };
        }),
      ),
      exactSearch(repoId, seedPaths),
      graphSearch(repoId, seedPaths),
    ]);

    const fusedRanking = reciprocalRankFusion(
      sectionResults.map((s) => s.ranking),
    );

    return {
      sections: sectionResults,
      exactChunks,
      graphChunks: graphResult.chunks,
      neighbors: graphResult.neighbors,
      fusedRanking,
    };
  }

  return {
    semanticSearch,
    keywordSearch,
    exactSearch,
    graphSearch,
    retrieveHybrid,
    retrieveSectionAware,
  };
}

export const retriever = createRetriever();
