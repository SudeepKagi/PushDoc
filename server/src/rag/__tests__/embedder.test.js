import { describe, it, expect, vi } from "vitest";
import { createEmbedder } from "../embedder.js";
import { BudgetExhaustedError } from "../budget.governor.js";

describe("embedder", () => {
  it("batches up to 100 uncached chunks and serves cache hits without calling OpenAI", async () => {
    const cache = new Map();
    const redisClient = {
      get: vi.fn(async (k) => cache.get(k) ?? null),
      set: vi.fn(async (k, v) => cache.set(k, v)),
    };
    const openai = {
      embed: vi.fn(async ({ texts }) => ({
        vectors: texts.map((_, idx) =>
          Float32Array.from({ length: 768 }, () => idx + 1),
        ),
        usage: { totalTokens: texts.length * 10 },
        costUsd: 0.0001,
      })),
    };

    const embedder = createEmbedder({ openai, redisClient });
    const chunks = Array.from({ length: 105 }, (_, i) => ({
      chunkId: `1:f.js:${i}`,
      content: `chunk content ${i}`,
    }));

    const first = await embedder.embedChunks(chunks, {
      repoId: "1",
      runId: "r1",
    });
    expect(first).toHaveLength(105);
    expect(first[0]).toBeInstanceOf(Float32Array);
    expect(first[0]).toHaveLength(768);
    expect(openai.embed).toHaveBeenCalledTimes(2); // 100 + 5

    // Second pass hits Redis cache for all 105 chunks
    openai.embed.mockClear();
    const second = await embedder.embedChunks(chunks, {
      repoId: "1",
      runId: "r2",
    });
    expect(second).toHaveLength(105);
    expect(second[104][0]).toBe(5);
    expect(openai.embed).not.toHaveBeenCalled();
  });

  it("enforces the 400K embed token cap per repo", async () => {
    const embedder = createEmbedder({
      openai: { embed: vi.fn() },
      redisClient: null,
    });

    await expect(
      embedder.embedChunks(
        [{ chunkId: "1:a.js:0", content: "x".repeat(400) }],
        { repoId: "1", maxTokensPerRepo: 50 },
      ),
    ).rejects.toThrow(BudgetExhaustedError);
  });
});
