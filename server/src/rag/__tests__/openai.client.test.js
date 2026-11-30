import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { UnrecoverableError } from "bullmq";
import { RateLimitError } from "openai";

vi.mock("../../utils/redis.js", () => ({
  redis: { get: vi.fn(), set: vi.fn() },
}));

const {
  createOpenAIClient,
  OPENAI_MODELS,
  computeCostMicros,
  computeWorstCaseMicros,
} = await import("../openai.client.js");

describe("openai.client pricing & guardrails", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.DRY_RUN;
    delete process.env.FIXTURE_MODE;
    delete process.env.LLM_ENABLED;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("computes cached and uncached gpt-6-luna costs in micro-dollars", () => {
    const micros = computeCostMicros({
      model: OPENAI_MODELS.CHAT,
      inputTokens: 10_000,
      cachedInputTokens: 8_000,
      outputTokens: 1_000,
    });
    // 2000 * $0.10/1M = $0.0002; 8000 * $0.01/1M = $0.00008; 1000 * $0.50/1M = $0.0005 => $0.00078 = 780 micros
    expect(micros).toBe(780);

    const worst = computeWorstCaseMicros({
      model: OPENAI_MODELS.CHAT,
      estimatedInputTokens: 10_000,
      maxOutputTokens: 2_000,
    });
    expect(worst).toBeGreaterThan(micros);
  });

  it("rejects disallowed models, disallowed reasoning efforts, and missing maxOutputTokens", async () => {
    const client = createOpenAIClient({ sdkClient: {}, redisClient: null });

    await expect(
      client.chat({ model: "gpt-6-astra", input: "hi", maxOutputTokens: 100 }),
    ).rejects.toThrow(UnrecoverableError);

    await expect(
      client.chat({ effort: "xhigh", input: "hi", maxOutputTokens: 100 }),
    ).rejects.toThrow(UnrecoverableError);

    await expect(
      client.chat({ input: "hi", maxOutputTokens: 0 }),
    ).rejects.toThrow(UnrecoverableError);
  });

  it("skips real API calls in DRY_RUN and FIXTURE_MODE without consuming budget", async () => {
    const sdkClient = {
      responses: { create: vi.fn() },
      embeddings: { create: vi.fn() },
    };
    const governor = {
      reserve: vi.fn(),
      reconcile: vi.fn(),
      recordFailure: vi.fn(),
      recordSuccess: vi.fn(),
    };
    const client = createOpenAIClient({
      sdkClient,
      redisClient: null,
      governor,
    });

    process.env.DRY_RUN = "true";
    const dryRes = await client.chat({ input: "test", maxOutputTokens: 500 });
    expect(dryRes.dryRun).toBe(true);
    expect(dryRes.costUsd).toBe(0);
    expect(sdkClient.responses.create).not.toHaveBeenCalled();
    expect(governor.reserve).not.toHaveBeenCalled();

    delete process.env.DRY_RUN;
    process.env.FIXTURE_MODE = "true";
    const fixEmbed = await client.embed({ texts: ["hello world"] });
    expect(fixEmbed.fixture).toBe(true);
    expect(fixEmbed.vectors[0]).toHaveLength(768);
    expect(sdkClient.embeddings.create).not.toHaveBeenCalled();
  });

  it("reserves before calling, reconciles actual usage, and caches response", async () => {
    const redisStore = new Map();
    const redisClient = {
      get: vi.fn(async (k) => redisStore.get(k) ?? null),
      set: vi.fn(async (k, v) => redisStore.set(k, v)),
    };
    const governor = {
      reserve: vi.fn(async ({ worstCaseMicros }) => ({
        reservedMicros: worstCaseMicros,
        dayKey: "budget:day:2026-11-28",
      })),
      reconcile: vi.fn(async () => ({})),
      recordSuccess: vi.fn(async () => {}),
      recordFailure: vi.fn(async () => {}),
    };
    const sdkClient = {
      responses: {
        create: vi.fn(async () => ({
          output_text: '{"ok":true}',
          usage: {
            input_tokens: 1000,
            input_tokens_details: { cached_tokens: 500, cache_write_tokens: 0 },
            output_tokens: 100,
            output_tokens_details: { reasoning_tokens: 20 },
          },
        })),
      },
    };

    const client = createOpenAIClient({ sdkClient, redisClient, governor });
    const first = await client.chat({
      instructions: "static prefix",
      input: "repo code",
      maxOutputTokens: 500,
      callerLabel: "fact-sheet",
      runId: "r1",
      repoId: "repo1",
    });

    expect(first.text).toBe('{"ok":true}');
    expect(first.cachedResponse).toBe(false);
    expect(governor.reserve).toHaveBeenCalledTimes(1);
    expect(governor.reconcile).toHaveBeenCalledTimes(1);
    expect(governor.recordSuccess).toHaveBeenCalledTimes(1);

    // Second identical call hits response cache — zero SDK or budget calls
    const second = await client.chat({
      instructions: "static prefix",
      input: "repo code",
      maxOutputTokens: 500,
      callerLabel: "fact-sheet",
      runId: "r2",
      repoId: "repo1",
    });
    expect(second.cachedResponse).toBe(true);
    expect(second.costUsd).toBe(0);
    expect(sdkClient.responses.create).toHaveBeenCalledTimes(1);
  });

  it("releases full reservation and marks retryable on 429 rate limit", async () => {
    const governor = {
      reserve: vi.fn(async ({ worstCaseMicros }) => ({
        reservedMicros: worstCaseMicros,
        dayKey: "budget:day:2026-11-28",
      })),
      reconcile: vi.fn(async () => ({})),
      recordSuccess: vi.fn(async () => {}),
      recordFailure: vi.fn(async () => {}),
    };
    const sdkClient = {
      responses: {
        create: vi
          .fn()
          .mockRejectedValue(
            new RateLimitError(
              429,
              { message: "rate limited" },
              "rate limited",
              new Headers(),
            ),
          ),
      },
    };

    const client = createOpenAIClient({
      sdkClient,
      redisClient: null,
      governor,
    });
    await expect(
      client.chat({
        input: "repo",
        maxOutputTokens: 200,
        serviceTier: "flex",
        runId: "r-429",
        retryOnTransient: false,
      }),
    ).rejects.toThrow();

    expect(governor.reconcile).toHaveBeenCalledWith(
      expect.objectContaining({ actualMicros: 0 }),
    );
    expect(governor.recordFailure).toHaveBeenCalledTimes(1);
  });
});
