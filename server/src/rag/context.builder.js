import RepoChunk from "../schema/repoChunk.schema.js";
import SymbolEdge from "../schema/symbolEdge.schema.js";
import {
  retriever as defaultRetriever,
  buildRetrievalQuery,
  identifyAnchorFiles,
  MANIFEST_FILE_RE,
  README_SECTION_QUERIES,
} from "./retriever.js";
import { estimateTokens } from "./openai.client.js";
import { redactSecrets } from "./secret.scanner.js";
import { formatCommitDiff, truncateText } from "../utils/text.format.js";

export const MAX_RAG_CONTEXT_TOKENS = 20_000;
const BUDGET_EXACT_TOKENS = 8_000;
const BUDGET_ANCHOR_TOKENS = 6_500;
const BUDGET_GRAPH_TOKENS = 4_000;
const BUDGET_METADATA_TOKENS = 2_000;

function fitToTokenBudget(
  chunks,
  maxTokens,
  seenIds,
  metaTracker = null,
  reason = "fused",
) {
  let remaining = maxTokens;
  const accepted = [];

  for (const chunk of chunks) {
    if (!chunk?.chunkId || seenIds.has(chunk.chunkId)) continue;
    const tokens = chunk.tokens || estimateTokens(chunk.content);
    if (tokens > remaining) continue;
    seenIds.add(chunk.chunkId);
    accepted.push({ ...chunk, tokens });
    if (metaTracker) {
      metaTracker.push({
        chunkId: chunk.chunkId,
        filePath: chunk.filePath,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
        tokens,
        section: chunk.section || null,
        bm25Score: Number((chunk.bm25Score || 0).toFixed(4)),
        semanticScore: Number((chunk.semanticScore || 0).toFixed(4)),
        rrfScore: Number((chunk.rrfScore || 0).toFixed(6)),
        sources: Array.isArray(chunk.sources) ? chunk.sources : [reason],
        reason: chunk.reason || reason,
      });
    }
    remaining -= tokens;
    if (remaining <= 0) break;
  }

  return { accepted, usedTokens: maxTokens - remaining };
}

function sanitizeChangedFiles(changedFiles = []) {
  return changedFiles.map((file) => {
    const { redacted } = redactSecrets(file.content || "", file.path || "");
    return {
      ...file,
      content: redacted,
    };
  });
}

export function createContextBuilder({
  retriever = defaultRetriever,
  ChunkModel = RepoChunk,
  EdgeModel = SymbolEdge,
} = {}) {
  async function loadAllKnownPathsAndManifests(id) {
    const manifestQuery = {
      repoId: id,
      filePath: { $regex: MANIFEST_FILE_RE },
    };
    const allManifestChunks =
      typeof ChunkModel.find === "function"
        ? await (async () => {
            const cursor = ChunkModel.find(manifestQuery);
            if (typeof cursor?.limit === "function")
              return cursor.limit(30).lean();
            if (typeof cursor?.lean === "function") return cursor.lean();
            return Array.isArray(cursor) ? cursor : [];
          })()
        : [];

    const manifestFiles = {};
    for (const chunk of allManifestChunks) {
      if (!chunk?.filePath) continue;
      manifestFiles[chunk.filePath] =
        (manifestFiles[chunk.filePath] || "") + (chunk.content || "") + "\n";
    }

    const distinctPaths =
      typeof ChunkModel.distinct === "function"
        ? await ChunkModel.distinct("filePath", { repoId: id })
        : [];

    return {
      manifestCandidates: allManifestChunks,
      manifestFiles,
      distinctPaths,
    };
  }

  async function build({
    repoId,
    repoName,
    repoOwner,
    repoStructure = "",
    existingReadme = "",
    commitData = null,
    changedFilesContent = [],
    mode = "full",
    runId = `rag-${Date.now()}`,
    maxTokens = MAX_RAG_CONTEXT_TOKENS,
  }) {
    const id = String(repoId);
    const sanitizedChanged = sanitizeChangedFiles(changedFilesContent);
    const changedFilePaths = [
      ...new Set([
        ...sanitizedChanged.map((f) => f.path).filter(Boolean),
        ...(commitData?.files || []).map((f) => f.filename).filter(Boolean),
      ]),
    ];

    const symbolEdges = await EdgeModel.find({ repoId: id })
      .select("fromFile toFile symbols kind")
      .limit(400)
      .lean();

    const {
      manifestCandidates,
      manifestFiles: rawManifestMap,
      distinctPaths,
    } = await loadAllKnownPathsAndManifests(id);

    const anchorInfo = identifyAnchorFiles({
      filePaths: [
        ...distinctPaths,
        ...Object.keys(rawManifestMap),
        ...changedFilePaths,
      ],
      manifestFiles: rawManifestMap,
      symbolEdges,
    });

    const query = buildRetrievalQuery(commitData, sanitizedChanged);
    const useSectionAware =
      mode === "full" && typeof retriever.retrieveSectionAware === "function";

    const seenIds = new Set();
    const retrievalMetaTracker = [];
    const commitDiffRaw = commitData ? formatCommitDiff(commitData) : "";
    const trimmedStructure = truncateText(repoStructure || "", 120);
    const trimmedDiff = truncateText(commitDiffRaw, 80);
    const metadataTokens = Math.min(
      BUDGET_METADATA_TOKENS,
      estimateTokens(trimmedStructure) + estimateTokens(trimmedDiff),
    );

    if (useSectionAware) {
      const sectionQueries = [...README_SECTION_QUERIES];
      if (commitData?.message || changedFilePaths.length > 0) {
        sectionQueries.unshift({
          section: "recentChanges",
          minQuotaTokens: 1500,
          query,
        });
      }

      const sectionResult = await retriever.retrieveSectionAware({
        repoId: id,
        sectionQueries,
        changedFilePaths,
        anchorFilePaths: anchorInfo.allAnchorPaths,
        topK: 20,
        runId,
      });

      const candidateIds = [
        ...new Set([
          ...sectionResult.sections.flatMap((s) =>
            s.ranking.map((r) => r.chunkId),
          ),
          ...sectionResult.fusedRanking.map((r) => r.chunkId),
        ]),
      ];

      const chunkDocs =
        candidateIds.length > 0
          ? await ChunkModel.find({
              repoId: id,
              chunkId: { $in: candidateIds },
            }).lean()
          : [];
      const docById = new Map(chunkDocs.map((d) => [d.chunkId, d]));

      // Merge exactChunks (anchors + changed) & manifestCandidates for guaranteed anchors
      const exactByFile = new Map();
      for (const c of [...manifestCandidates, ...sectionResult.exactChunks]) {
        if (!c?.chunkId) continue;
        if (!exactByFile.has(c.filePath)) exactByFile.set(c.filePath, []);
        exactByFile.get(c.filePath).push(c);
      }

      const orderedAnchorChunks = [];
      for (const p of anchorInfo.manifests) {
        const fileChunks = exactByFile.get(p) || [];
        if (fileChunks.length > 0) orderedAnchorChunks.push(fileChunks[0]);
      }
      for (const p of anchorInfo.entryPoints) {
        const fileChunks = exactByFile.get(p) || [];
        if (fileChunks.length > 0) orderedAnchorChunks.push(fileChunks[0]);
      }
      for (const ranked of anchorInfo.centralRanked) {
        const fileChunks = exactByFile.get(ranked.filePath) || [];
        if (fileChunks.length > 0) orderedAnchorChunks.push(fileChunks[0]);
      }

      const changedExactChunks = changedFilePaths.flatMap(
        (p) => exactByFile.get(p) || [],
      );

      const changedBudget = Math.min(
        maxTokens > 20_000 ? 6_000 : 4_000,
        Math.max(0, maxTokens - metadataTokens),
      );
      const changedFit = fitToTokenBudget(
        changedExactChunks.map((c) => ({ ...c, sources: ["exact"] })),
        changedBudget,
        seenIds,
        retrievalMetaTracker,
        "changed-file",
      );

      const anchorBudget = Math.min(
        maxTokens > 20_000
          ? Math.round(
              BUDGET_ANCHOR_TOKENS * (maxTokens / MAX_RAG_CONTEXT_TOKENS),
            )
          : BUDGET_ANCHOR_TOKENS,
        Math.max(0, maxTokens - metadataTokens - changedFit.usedTokens),
      );
      const anchorFit = fitToTokenBudget(
        orderedAnchorChunks.map((c) => ({ ...c, sources: ["exact"] })),
        anchorBudget,
        seenIds,
        retrievalMetaTracker,
        "anchor",
      );

      // Reserve per-section minimum quotas (scaled proportionally for 20K/40K budgets)
      const remainingForSections = Math.max(
        0,
        maxTokens -
          metadataTokens -
          changedFit.usedTokens -
          anchorFit.usedTokens,
      );
      const budgetMultiplier = Math.max(1, maxTokens / MAX_RAG_CONTEXT_TOKENS);
      const totalRequestedQuota = sectionResult.sections.reduce(
        (acc, s) =>
          acc + Math.round((s.minQuotaTokens || 1500) * budgetMultiplier),
        0,
      );
      const quotaScale =
        totalRequestedQuota > remainingForSections && totalRequestedQuota > 0
          ? remainingForSections / totalRequestedQuota
          : 1;

      const semanticChunkIds = new Set(
        sectionResult.sections.flatMap((s) =>
          s.semanticHits.map((h) => h.chunkId),
        ),
      );
      const bm25ChunkIds = new Set(
        sectionResult.sections.flatMap((s) => s.bm25Hits.map((h) => h.chunkId)),
      );
      const exactChunkIds = new Set(
        [...manifestCandidates, ...sectionResult.exactChunks].map(
          (c) => c.chunkId,
        ),
      );
      const graphChunkIds = new Set(
        sectionResult.graphChunks.map((c) => c.chunkId),
      );

      const sourcesForChunk = (chunkId, fallbackSource) => {
        const srcs = [];
        if (semanticChunkIds.has(chunkId)) srcs.push("vector");
        if (bm25ChunkIds.has(chunkId)) srcs.push("bm25");
        if (exactChunkIds.has(chunkId)) srcs.push("exact");
        if (graphChunkIds.has(chunkId)) srcs.push("graph");
        return srcs.length > 0 ? srcs : [fallbackSource];
      };

      let usedSectionTokens = 0;
      const sectionAccepted = [];
      const sectionStats = {};

      for (const sec of sectionResult.sections) {
        const allowance = Math.min(
          Math.floor(
            (sec.minQuotaTokens || 1500) * budgetMultiplier * quotaScale,
          ),
          Math.max(0, remainingForSections - usedSectionTokens),
        );
        const candidates = sec.ranking
          .map((r) => {
            const doc = docById.get(r.chunkId);
            return doc
              ? {
                  ...doc,
                  section: sec.section,
                  bm25Score: r.bm25Score,
                  semanticScore: r.semanticScore,
                  rrfScore: r.rrfScore,
                  sources: sourcesForChunk(r.chunkId, "bm25"),
                  reason: `section:${sec.section}`,
                }
              : null;
          })
          .filter(Boolean);

        const fit = fitToTokenBudget(
          candidates,
          allowance,
          seenIds,
          retrievalMetaTracker,
          `section:${sec.section}`,
        );
        usedSectionTokens += fit.usedTokens;
        sectionAccepted.push(...fit.accepted);
        sectionStats[sec.section] = {
          query: sec.query,
          quotaTokens: allowance,
          usedTokens: fit.usedTokens,
          chunksIncluded: fit.accepted.length,
        };
      }

      // Fill remaining budget with global RRF + graph neighbor chunks
      const leftoverBudget = Math.max(
        0,
        maxTokens -
          metadataTokens -
          changedFit.usedTokens -
          anchorFit.usedTokens -
          usedSectionTokens,
      );

      const globalFusedCandidates = sectionResult.fusedRanking
        .map((r) => {
          const doc = docById.get(r.chunkId);
          return doc
            ? {
                ...doc,
                rrfScore: r.rrfScore,
                sources: sourcesForChunk(r.chunkId, "bm25"),
                reason: "global-rrf",
              }
            : null;
        })
        .filter(Boolean);

      const globalFit = fitToTokenBudget(
        [
          ...globalFusedCandidates,
          ...sectionResult.graphChunks.map((c) => ({
            ...c,
            sources: sourcesForChunk(c.chunkId, "graph"),
          })),
        ],
        leftoverBudget,
        seenIds,
        retrievalMetaTracker,
        "global-rrf",
      );

      const retrievedChunks = [
        ...changedFit.accepted,
        ...anchorFit.accepted,
        ...sectionAccepted,
        ...globalFit.accepted,
      ];

      const retrieverContributions = {
        vector: { chunks: 0, tokens: 0 },
        bm25: { chunks: 0, tokens: 0 },
        exact: { chunks: 0, tokens: 0 },
        graph: { chunks: 0, tokens: 0 },
      };
      for (const item of retrievalMetaTracker) {
        const srcs = item.sources || [];
        for (const s of srcs) {
          if (retrieverContributions[s]) {
            retrieverContributions[s].chunks += 1;
            retrieverContributions[s].tokens += item.tokens || 0;
          }
        }
      }

      const manifestFiles = {};
      for (const chunk of retrievedChunks) {
        if (MANIFEST_FILE_RE.test(chunk.filePath || "")) {
          manifestFiles[chunk.filePath] =
            (manifestFiles[chunk.filePath] || "") +
            (chunk.content || "") +
            "\n";
        }
      }

      const includedAnchorSet = new Set(retrievedChunks.map((c) => c.filePath));
      const totalTokens =
        metadataTokens +
        changedFit.usedTokens +
        anchorFit.usedTokens +
        usedSectionTokens +
        globalFit.usedTokens;

      return {
        repoId: id,
        repoName,
        repoOwner,
        repoStructure: trimmedStructure,
        existingReadme: existingReadme || "",
        commitDiff: trimmedDiff,
        changedFiles: sanitizedChanged,
        retrievedChunks,
        exactChunks: [...changedFit.accepted, ...anchorFit.accepted],
        graphChunks: sectionResult.graphChunks.filter((c) =>
          includedAnchorSet.has(c.filePath),
        ),
        fusedChunks: [...sectionAccepted, ...globalFit.accepted],
        manifestFiles,
        symbolEdges,
        neighbors: sectionResult.neighbors,
        retrieval: {
          strategy: "section-aware-rrf",
          query,
          queries: sectionResult.sections.map((s) => ({
            section: s.section,
            query: s.query,
          })),
          sectionStats,
          retrieverContributions,
          anchors: {
            expectedManifests: anchorInfo.manifests,
            expectedEntryPoints: anchorInfo.entryPoints,
            centralByInDegree: anchorInfo.centralRanked,
            includedAnchors: anchorInfo.allAnchorPaths.filter((p) =>
              includedAnchorSet.has(p),
            ),
            missingAnchors: anchorInfo.allAnchorPaths.filter(
              (p) => !includedAnchorSet.has(p),
            ),
          },
          retrievedFiles: retrievalMetaTracker,
          semanticHits: sectionResult.sections.reduce(
            (a, s) => a + s.semanticHits.length,
            0,
          ),
          bm25Hits: sectionResult.sections.reduce(
            (a, s) => a + s.bm25Hits.length,
            0,
          ),
          exactHits: changedFit.accepted.length + anchorFit.accepted.length,
          graphHits: globalFit.accepted.filter((c) => !c.rrfScore).length,
          totalChunks: retrievedChunks.length,
          totalTokens,
        },
      };
    }

    // Legacy / single-query hybrid path (patch mode or custom mock retrievers)
    const {
      semanticHits,
      bm25Hits,
      exactChunks,
      graphChunks,
      neighbors,
      fusedRanking,
    } = await retriever.retrieveHybrid({
      repoId: id,
      queryText: query,
      changedFilePaths,
      topK: 25,
      runId,
    });

    const fusedChunkIds = fusedRanking.map((r) => r.chunkId);
    const fusedDocs =
      fusedChunkIds.length > 0
        ? await ChunkModel.find({
            repoId: id,
            chunkId: { $in: fusedChunkIds },
          }).lean()
        : [];
    const fusedById = new Map(fusedDocs.map((d) => [d.chunkId, d]));
    const orderedFused = fusedRanking
      .map((r) => ({ ...fusedById.get(r.chunkId), rrfScore: r.rrfScore }))
      .filter((c) => Boolean(c?.chunkId));

    const exactBudget = Math.min(
      BUDGET_EXACT_TOKENS,
      Math.max(0, maxTokens - metadataTokens),
    );
    const exactFit = fitToTokenBudget(
      exactChunks,
      exactBudget,
      seenIds,
      retrievalMetaTracker,
      "exact",
    );

    const graphBudget = Math.min(
      BUDGET_GRAPH_TOKENS,
      Math.max(0, maxTokens - metadataTokens - exactFit.usedTokens),
    );
    const graphFit = fitToTokenBudget(
      graphChunks,
      graphBudget,
      seenIds,
      retrievalMetaTracker,
      "graph",
    );

    const remainingAfterCore = Math.max(
      0,
      maxTokens - metadataTokens - exactFit.usedTokens - graphFit.usedTokens,
    );

    const manifestFit = fitToTokenBudget(
      manifestCandidates,
      Math.min(3000, remainingAfterCore),
      seenIds,
      retrievalMetaTracker,
      "manifest",
    );
    const fusedFit = fitToTokenBudget(
      orderedFused,
      Math.max(0, remainingAfterCore - manifestFit.usedTokens),
      seenIds,
      retrievalMetaTracker,
      "fused",
    );

    const retrievedChunks = [
      ...exactFit.accepted,
      ...manifestFit.accepted,
      ...graphFit.accepted,
      ...fusedFit.accepted,
    ];

    const manifestFiles = {};
    for (const chunk of retrievedChunks) {
      if (MANIFEST_FILE_RE.test(chunk.filePath || "")) {
        manifestFiles[chunk.filePath] =
          (manifestFiles[chunk.filePath] || "") + chunk.content + "\n";
      }
    }

    const totalTokens =
      metadataTokens +
      exactFit.usedTokens +
      graphFit.usedTokens +
      manifestFit.usedTokens +
      fusedFit.usedTokens;

    return {
      repoId: id,
      repoName,
      repoOwner,
      repoStructure: trimmedStructure,
      existingReadme: existingReadme || "",
      commitDiff: trimmedDiff,
      changedFiles: sanitizedChanged,
      retrievedChunks,
      exactChunks: exactFit.accepted,
      graphChunks: graphFit.accepted,
      fusedChunks: fusedFit.accepted,
      manifestFiles,
      symbolEdges,
      neighbors,
      retrieval: {
        strategy: "hybrid-single",
        query,
        semanticHits: semanticHits.length,
        bm25Hits: bm25Hits.length,
        exactHits: exactFit.accepted.length,
        graphHits: graphFit.accepted.length,
        totalChunks: retrievedChunks.length,
        totalTokens,
      },
    };
  }

  return { build };
}

export const contextBuilder = createContextBuilder();
