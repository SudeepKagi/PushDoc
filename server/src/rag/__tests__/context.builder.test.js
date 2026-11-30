import { describe, it, expect, vi } from "vitest";
import { createContextBuilder } from "../context.builder.js";

describe("context.builder", () => {
  it("deduplicates chunks across strategies and enforces the 20K token ceiling", async () => {
    const bigChunk = {
      chunkId: "1:src/big.js:0",
      filePath: "src/big.js",
      content: "x".repeat(40_000), // 10,000 tokens
      tokens: 10_000,
    };
    const exactChunk = {
      chunkId: "1:src/index.js:0",
      filePath: "src/index.js",
      content: "export const app = true;",
      tokens: 10,
    };
    const graphChunk = {
      chunkId: "1:src/helper.js:0",
      filePath: "src/helper.js",
      content: "export function help() {}",
      tokens: 10,
    };
    const pkgChunk = {
      chunkId: "1:package.json:0",
      filePath: "package.json",
      content: '{"name":"demo","scripts":{"test":"vitest"}}',
      tokens: 15,
    };

    const retriever = {
      retrieveHybrid: vi.fn().mockResolvedValue({
        semanticHits: [{ chunkId: bigChunk.chunkId }],
        bm25Hits: [{ chunkId: exactChunk.chunkId }],
        exactChunks: [exactChunk],
        graphChunks: [graphChunk],
        neighbors: {
          consumers: [],
          dependencies: ["src/helper.js"],
          allNeighbors: ["src/helper.js"],
        },
        fusedRanking: [
          { chunkId: exactChunk.chunkId, rrfScore: 0.03 },
          { chunkId: bigChunk.chunkId, rrfScore: 0.01 },
        ],
      }),
    };

    const ChunkModel = {
      find: vi.fn((query) => {
        if (query.filePath?.$regex) {
          return { limit: () => ({ lean: async () => [pkgChunk] }) };
        }
        return { lean: async () => [exactChunk, bigChunk] };
      }),
    };

    const EdgeModel = {
      find: vi.fn(() => ({
        select: () => ({ limit: () => ({ lean: async () => [] }) }),
      })),
    };

    const builder = createContextBuilder({ retriever, ChunkModel, EdgeModel });
    const ctx = await builder.build({
      repoId: "1",
      repoName: "demo",
      repoOwner: "o",
      repoStructure: "src/\n  index.js",
      commitData: {
        message: "feat: init",
        files: [{ filename: "src/index.js", status: "modified" }],
      },
      changedFilesContent: [
        {
          path: "src/index.js",
          content: "OPENAI=sk-proj-abcdefghijklmnopqrstuvwxyz123456",
        },
      ],
      maxTokens: 5_000,
    });

    // Exact, package.json, and graph chunks fit; bigChunk (10K tokens) dropped by 5K cap
    expect(ctx.retrievedChunks.map((c) => c.chunkId)).toEqual([
      "1:src/index.js:0",
      "1:package.json:0",
      "1:src/helper.js:0",
    ]);
    expect(ctx.retrieval.totalTokens).toBeLessThanOrEqual(5_000);
    expect(ctx.manifestFiles["package.json"]).toContain('"test":"vitest"');
    expect(ctx.changedFiles[0].content).toContain("[REDACTED:openai-key]");
  });

  it("includes manifests, Dockerfile, entry points, central in-degree files, and per-section quotas in full mode", async () => {
    const allChunks = [
      {
        chunkId: "2:package.json:0",
        filePath: "package.json",
        content: '{"name":"mono","main":"src/index.js"}',
        tokens: 20,
      },
      {
        chunkId: "2:Dockerfile:0",
        filePath: "Dockerfile",
        content: "FROM node:22-alpine",
        tokens: 15,
      },
      {
        chunkId: "2:src/index.js:0",
        filePath: "src/index.js",
        content: "import './core/hub.js';",
        tokens: 20,
      },
      {
        chunkId: "2:src/core/hub.js:0",
        filePath: "src/core/hub.js",
        content: "export const hub = () => {};",
        tokens: 20,
      },
      {
        chunkId: "2:src/routes/users.js:0",
        filePath: "src/routes/users.js",
        content: "router.get('/users', fn)",
        tokens: 20,
      },
    ];
    const edges = [
      { fromFile: "src/index.js", toFile: "src/core/hub.js", kind: "import" },
      {
        fromFile: "src/routes/users.js",
        toFile: "src/core/hub.js",
        kind: "import",
      },
    ];

    const retriever = {
      retrieveSectionAware: vi.fn().mockResolvedValue({
        sections: [
          {
            section: "overview",
            query: "overview",
            minQuotaTokens: 500,
            semanticHits: [],
            bm25Hits: [{ chunkId: "2:src/index.js:0" }],
            ranking: [
              {
                chunkId: "2:src/index.js:0",
                rrfScore: 0.03,
                bm25Score: 2,
                semanticScore: 0,
              },
            ],
          },
          {
            section: "apiRoutes",
            query: "api",
            minQuotaTokens: 500,
            semanticHits: [],
            bm25Hits: [{ chunkId: "2:src/routes/users.js:0" }],
            ranking: [
              {
                chunkId: "2:src/routes/users.js:0",
                rrfScore: 0.03,
                bm25Score: 3,
                semanticScore: 0,
              },
            ],
          },
        ],
        exactChunks: allChunks.slice(0, 4),
        graphChunks: [],
        neighbors: { consumers: [], dependencies: [], allNeighbors: [] },
        fusedRanking: [
          { chunkId: "2:src/routes/users.js:0", rrfScore: 0.03 },
          { chunkId: "2:src/index.js:0", rrfScore: 0.02 },
        ],
      }),
    };

    const ChunkModel = {
      distinct: vi.fn().mockResolvedValue(allChunks.map((c) => c.filePath)),
      find: vi.fn((q) => {
        if (q.filePath?.$regex) {
          return {
            limit: () => ({
              lean: async () =>
                allChunks.filter(
                  (c) =>
                    c.filePath === "package.json" ||
                    c.filePath === "Dockerfile",
                ),
            }),
          };
        }
        return { lean: async () => allChunks };
      }),
    };

    const EdgeModel = {
      find: vi.fn(() => ({
        select: () => ({ limit: () => ({ lean: async () => edges }) }),
      })),
    };

    const builder = createContextBuilder({ retriever, ChunkModel, EdgeModel });
    const ctx = await builder.build({
      repoId: "2",
      repoName: "mono",
      repoOwner: "o",
      repoStructure: "package.json\nDockerfile\nsrc/index.js",
      mode: "full",
      maxTokens: 10_000,
    });

    const includedPaths = ctx.retrievedChunks.map((c) => c.filePath);
    expect(includedPaths).toContain("package.json");
    expect(includedPaths).toContain("Dockerfile");
    expect(includedPaths).toContain("src/index.js");
    expect(includedPaths).toContain("src/core/hub.js");
    expect(includedPaths).toContain("src/routes/users.js");
    expect(ctx.retrieval.strategy).toBe("section-aware-rrf");
    expect(ctx.retrieval.anchors.missingAnchors).toEqual([]);
    expect(ctx.retrieval.totalTokens).toBeLessThanOrEqual(10_000);
  });
});
