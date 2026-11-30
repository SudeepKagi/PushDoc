import { describe, it, expect, vi } from "vitest";
import {
  createQdrantService,
  collectionNameForRepo,
} from "../qdrant.client.js";

describe("qdrant.client", () => {
  it("derives collection names strictly server-side from repoId", () => {
    expect(collectionNameForRepo(12345)).toBe("repo-12345");
    expect(collectionNameForRepo("abc_99")).toBe("repo-abc_99");
    expect(() => collectionNameForRepo("../etc")).toThrow(/Invalid repoId/);
  });

  it("creates collection with 768-dim cosine vectors and payload indexes, then upserts and searches", async () => {
    const sdkClient = {
      collectionExists: vi
        .fn()
        .mockResolvedValueOnce({ exists: false })
        .mockResolvedValue({ exists: true }),
      createCollection: vi.fn().mockResolvedValue(true),
      createPayloadIndex: vi.fn().mockResolvedValue({}),
      upsert: vi.fn().mockResolvedValue({ status: "completed" }),
      query: vi.fn().mockResolvedValue({
        points: [
          {
            id: "uuid-1",
            score: 0.91,
            payload: { chunkId: "10:src/app.js:0", filePath: "src/app.js" },
          },
        ],
      }),
      delete: vi.fn().mockResolvedValue({ status: "completed" }),
      deleteCollection: vi.fn().mockResolvedValue(true),
    };

    const service = createQdrantService({ sdkClient });
    const chunks = [
      {
        chunkId: "10:src/app.js:0",
        filePath: "src/app.js",
        startLine: 1,
        endLine: 20,
        chunkType: "module",
        symbols: ["app"],
        language: "javascript",
        sha: "sha1",
      },
    ];
    const vectors = [new Float32Array(768).fill(0.1)];

    await service.upsertChunks("10", chunks, vectors);
    expect(sdkClient.createCollection).toHaveBeenCalledWith("repo-10", {
      vectors: { size: 768, distance: "Cosine" },
      hnsw_config: { m: 16, ef_construct: 100 },
    });
    expect(sdkClient.createPayloadIndex).toHaveBeenCalledTimes(5);
    expect(sdkClient.upsert).toHaveBeenCalledTimes(1);

    const hits = await service.vectorSearch("10", vectors[0], { topK: 5 });
    expect(hits).toEqual([
      {
        chunkId: "10:src/app.js:0",
        score: 0.91,
        filePath: "src/app.js",
        payload: { chunkId: "10:src/app.js:0", filePath: "src/app.js" },
      },
    ]);

    await service.deleteByFile("10", ["src/app.js"]);
    expect(sdkClient.delete).toHaveBeenCalled();

    await service.deleteCollection("10");
    expect(sdkClient.deleteCollection).toHaveBeenCalledWith("repo-10");
  });
});
