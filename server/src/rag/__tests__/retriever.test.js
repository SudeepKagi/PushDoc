import { describe, it, expect, vi } from "vitest";
import {
  createRetriever,
  reciprocalRankFusion,
  buildRetrievalQuery,
} from "../retriever.js";

describe("reciprocalRankFusion", () => {
  it("boosts chunks appearing near the top of multiple retrieval lists", () => {
    const semantic = [
      { chunkId: "c1", filePath: "a.js" },
      { chunkId: "c2", filePath: "b.js" },
    ];
    const bm25 = [
      { chunkId: "c2", filePath: "b.js" },
      { chunkId: "c3", filePath: "c.js" },
    ];

    const fused = reciprocalRankFusion([semantic, bm25]);
    expect(fused[0].chunkId).toBe("c2");
    expect(fused.map((f) => f.chunkId)).toEqual(["c2", "c1", "c3"]);
  });
});

describe("buildRetrievalQuery", () => {
  it("extracts commit message, filenames, and diff identifiers", () => {
    const q = buildRetrievalQuery({ message: "feat: add rate limiter" }, [
      {
        path: "src/middlewares/rateLimiter.js",
        patch: "+export function createLimiter() {}",
      },
    ]);
    expect(q).toContain("add rate limiter");
    expect(q).toContain("rateLimiter.js");
    expect(q).toContain("createLimiter");
  });
});

describe("createRetriever", () => {
  it("runs all 4 strategies in parallel and degrades gracefully when vector search fails", async () => {
    const retriever = createRetriever({
      embedder: { embedQuery: vi.fn().mockRejectedValue(new Error("429")) },
      qdrant: { vectorSearch: vi.fn() },
      searchBm25: vi
        .fn()
        .mockResolvedValue([
          { chunkId: "1:a.js:0", filePath: "a.js", score: 2.1 },
        ]),
      getOneHopNeighbors: vi.fn().mockResolvedValue({
        consumers: ["b.js"],
        dependencies: [],
        allNeighbors: ["b.js"],
      }),
      ChunkModel: {
        find: vi.fn(() => ({
          sort: () => ({
            lean: async () => [
              { chunkId: "1:a.js:0", filePath: "a.js", content: "x" },
            ],
          }),
        })),
      },
      EdgeModel: {},
    });

    const result = await retriever.retrieveHybrid({
      repoId: "1",
      queryText: "auth middleware",
      changedFilePaths: ["a.js"],
    });

    expect(result.semanticHits).toEqual([]);
    expect(result.bm25Hits).toHaveLength(1);
    expect(result.exactChunks).toHaveLength(1);
    expect(result.graphChunks).toHaveLength(1);
    expect(result.fusedRanking[0].chunkId).toBe("1:a.js:0");
  });

  it("executes section-aware retrieval across overview, installRun, architecture, configEnv, and apiRoutes", async () => {
    const searchBm25 = vi.fn(async (_repoId, query) => {
      if (query.includes("router"))
        return [
          {
            chunkId: "1:routes/api.js:0",
            filePath: "routes/api.js",
            score: 3.2,
          },
        ];
      if (query.includes("environment"))
        return [
          { chunkId: "1:.env.example:0", filePath: ".env.example", score: 2.8 },
        ];
      return [
        { chunkId: "1:src/index.js:0", filePath: "src/index.js", score: 1.5 },
      ];
    });

    const retriever = createRetriever({
      embedder: { embedQuery: vi.fn().mockRejectedValue(new Error("offline")) },
      qdrant: { vectorSearch: vi.fn() },
      searchBm25,
      getOneHopNeighbors: vi
        .fn()
        .mockResolvedValue({
          consumers: [],
          dependencies: [],
          allNeighbors: [],
        }),
      ChunkModel: {
        find: vi.fn(() => ({
          sort: () => ({
            lean: async () => [
              {
                chunkId: "1:package.json:0",
                filePath: "package.json",
                content: "{}",
              },
            ],
          }),
        })),
      },
      EdgeModel: {},
    });

    const res = await retriever.retrieveSectionAware({
      repoId: "1",
      anchorFilePaths: ["package.json"],
    });

    expect(res.sections).toHaveLength(5);
    expect(res.sections.map((s) => s.section)).toEqual([
      "overview",
      "installRun",
      "architecture",
      "configEnv",
      "apiRoutes",
    ]);
    expect(searchBm25).toHaveBeenCalledTimes(5);
    expect(res.fusedRanking.length).toBeGreaterThan(0);
  });
});
