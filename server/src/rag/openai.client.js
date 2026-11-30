import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { UnrecoverableError } from "bullmq";
import OpenAI, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  InternalServerError,
  RateLimitError,
} from "openai";
import { redis as defaultRedis } from "../utils/redis.js";
import {
  budgetGovernor as defaultGovernor,
  MICRO_PER_USD,
} from "./budget.governor.js";
import { ragLog as log } from "../utils/logger.js";

export const OPENAI_MODELS = {
  CHAT: "gpt-6-luna",
  EMBED: "text-embedding-3-small",
};

export const EMBED_DIMENSIONS = 768;

// Verified against OpenAI pricing table (USD per 1M tokens)
export const PRICING = {
  "gpt-6-luna": {
    inPer1M: 0.1,
    cachedInPer1M: 0.01,
    cacheWrite30mPer1M: 0.125,
    cacheWrite12hPer1M: 0.25,
    outPer1M: 0.5,
  },
  "text-embedding-3-small": {
    inPer1M: 0.02,
    cachedInPer1M: 0.02,
    cacheWrite30mPer1M: 0.02,
    cacheWrite12hPer1M: 0.02,
    outPer1M: 0,
  },
};

const ALLOWED_CHAT_MODELS = new Set([OPENAI_MODELS.CHAT]);
const ALLOWED_EMBED_MODELS = new Set([OPENAI_MODELS.EMBED]);
const ALLOWED_EFFORTS = new Set(["low", "medium"]);
const RESPONSE_CACHE_TTL_SECONDS = 24 * 60 * 60;
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.resolve(MODULE_DIR, "../../evals/fixtures");

export function estimateTokens(text) {
  if (!text || typeof text !== "string") return 0;
  return Math.ceil(text.length / 4);
}

export function computePromptHash(payload) {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

/**
 * OpenAI Responses strict `json_schema` disallows `maxItems`/`maxLength` on
 * the wire format even when schemas declare them for local enforcement.
 */
export function stripUnsupportedStrictSchemaKeywords(node) {
  if (!node || typeof node !== "object") return node;
  if (Array.isArray(node))
    return node.map(stripUnsupportedStrictSchemaKeywords);
  const cleaned = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "maxItems" || k === "maxLength") continue;
    cleaned[k] = stripUnsupportedStrictSchemaKeywords(v);
  }
  return cleaned;
}

export function computeCostMicros({
  model,
  inputTokens = 0,
  cachedInputTokens = 0,
  cacheWrite30mTokens = 0,
  cacheWrite12hTokens = 0,
  outputTokens = 0,
}) {
  const rates = PRICING[model];
  if (!rates) {
    throw new UnrecoverableError(`Disallowed OpenAI model: ${model}`);
  }

  const cached = Math.min(inputTokens, Math.max(0, cachedInputTokens));
  const write30 = Math.max(0, cacheWrite30mTokens);
  const write12 = Math.max(0, cacheWrite12hTokens);
  const uncached = Math.max(0, inputTokens - cached - write30 - write12);

  const usd =
    (uncached * rates.inPer1M +
      cached * rates.cachedInPer1M +
      write30 * rates.cacheWrite30mPer1M +
      write12 * rates.cacheWrite12hPer1M +
      Math.max(0, outputTokens) * rates.outPer1M) /
    1_000_000;

  return Math.ceil(usd * MICRO_PER_USD);
}

export function computeWorstCaseMicros({
  model,
  estimatedInputTokens,
  maxOutputTokens = 0,
}) {
  const rates = PRICING[model];
  if (!rates) {
    throw new UnrecoverableError(`Disallowed OpenAI model: ${model}`);
  }

  const worstInRate = Math.max(rates.inPer1M, rates.cacheWrite30mPer1M ?? 0);
  const usd =
    (Math.max(0, estimatedInputTokens) * worstInRate +
      Math.max(0, maxOutputTokens) * rates.outPer1M) /
    1_000_000;

  return Math.ceil(usd * MICRO_PER_USD);
}

export function isRetryableOpenAIError(error) {
  if (!error) return false;
  if (error instanceof UnrecoverableError) return false;
  if (error instanceof RateLimitError || error.status === 429) return true;
  if (
    error instanceof InternalServerError ||
    (error.status >= 500 && error.status < 600)
  ) {
    return true;
  }
  if (
    error instanceof APIConnectionError ||
    error instanceof APIConnectionTimeoutError
  ) {
    return true;
  }
  if (error instanceof APIError && error.status === undefined) {
    return true;
  }
  return false;
}

function normalizeMessagesToResponsesInput({ instructions, input, messages }) {
  if (input !== undefined) {
    return {
      instructions: instructions ?? null,
      input,
    };
  }

  if (!Array.isArray(messages) || messages.length === 0) {
    throw new UnrecoverableError(
      "OpenAI chat() requires input or non-empty messages",
    );
  }

  const systemParts = [];
  const conversation = [];

  for (const msg of messages) {
    if (msg.role === "system" || msg.role === "developer") {
      systemParts.push(String(msg.content ?? ""));
    } else {
      conversation.push({
        role: msg.role === "assistant" ? "assistant" : "user",
        content: String(msg.content ?? ""),
      });
    }
  }

  const resolvedInstructions =
    instructions ?? (systemParts.length > 0 ? systemParts.join("\n\n") : null);

  const resolvedInput =
    conversation.length === 1 && conversation[0].role === "user"
      ? conversation[0].content
      : conversation;

  return { instructions: resolvedInstructions, input: resolvedInput };
}

function loadFixture({ callerLabel, promptHash, kind }) {
  const byHashPath = path.join(
    FIXTURES_DIR,
    `${callerLabel}-${promptHash.slice(0, 12)}.json`,
  );
  const byLabelPath = path.join(FIXTURES_DIR, `${callerLabel}.json`);
  const target = fs.existsSync(byHashPath)
    ? byHashPath
    : fs.existsSync(byLabelPath)
      ? byLabelPath
      : null;

  if (!target) {
    if (kind === "embed") {
      return {
        vectors: null,
        usage: { totalTokens: 0 },
        costUsd: 0,
        fixture: true,
      };
    }
    return {
      text: "{}",
      usage: {
        inputTokens: 0,
        cachedInputTokens: 0,
        outputTokens: 0,
        reasoningTokens: 0,
      },
      costUsd: 0,
      fixture: true,
    };
  }

  return JSON.parse(fs.readFileSync(target, "utf8"));
}

function defaultDryRunText(responseFormat) {
  if (
    responseFormat?.type === "json_schema" ||
    responseFormat?.type === "json_object"
  ) {
    return JSON.stringify({ dryRun: true });
  }
  return "# Dry Run README";
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createOpenAIClient({
  sdkClient = null,
  redisClient = defaultRedis,
  governor = defaultGovernor,
} = {}) {
  let cachedSdk = sdkClient;

  function getSdk() {
    if (cachedSdk) return cachedSdk;
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) {
      throw new UnrecoverableError("OPENAI_API_KEY is not configured");
    }
    // maxRetries: 0 — retry budget (max 2 attempts) is enforced explicitly by caller/BullMQ
    cachedSdk = new OpenAI({ apiKey, maxRetries: 0 });
    return cachedSdk;
  }

  async function chat({
    model = OPENAI_MODELS.CHAT,
    instructions,
    input,
    messages,
    maxOutputTokens,
    effort = "low",
    serviceTier,
    responseFormat,
    callerLabel = "rag-chat",
    promptCacheKey,
    runId = `run-${Date.now()}`,
    repoId = "global",
    bypassCache = false,
    retryOnTransient = false,
  }) {
    if (process.env.LLM_ENABLED === "false") {
      throw new UnrecoverableError("LLM_ENABLED=false");
    }

    if (!ALLOWED_CHAT_MODELS.has(model)) {
      throw new UnrecoverableError(
        `Model "${model}" is not allowed; only ${OPENAI_MODELS.CHAT} is permitted`,
      );
    }

    if (!ALLOWED_EFFORTS.has(effort)) {
      throw new UnrecoverableError(
        `Reasoning effort "${effort}" is not allowed; use "low" or "medium"`,
      );
    }

    if (!Number.isFinite(maxOutputTokens) || maxOutputTokens <= 0) {
      throw new UnrecoverableError("maxOutputTokens must be a positive number");
    }

    const { instructions: resolvedInstructions, input: resolvedInput } =
      normalizeMessagesToResponsesInput({ instructions, input, messages });

    const promptHash = computePromptHash({
      model,
      effort,
      instructions: resolvedInstructions,
      input: resolvedInput,
      responseFormat: responseFormat ?? null,
    });

    if (process.env.FIXTURE_MODE === "true") {
      const fixture = loadFixture({ callerLabel, promptHash, kind: "chat" });
      return {
        text: fixture.text ?? "",
        usage: fixture.usage ?? {
          inputTokens: 0,
          cachedInputTokens: 0,
          outputTokens: 0,
          reasoningTokens: 0,
        },
        costUsd: 0,
        cachedResponse: false,
        fixture: true,
      };
    }

    const cacheKey = `rag:resp:${promptHash}`;
    if (!bypassCache && redisClient) {
      const cachedRaw = await redisClient.get(cacheKey);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        log.debug("Response cache hit", {
          callerLabel,
          promptHash: promptHash.slice(0, 12),
        });
        return {
          text: cached.text,
          usage: cached.usage,
          status: cached.status ?? "completed",
          incompleteReason: cached.incompleteReason ?? null,
          costUsd: 0,
          cachedResponse: true,
        };
      }
    }

    const inputTextForEstimate =
      (resolvedInstructions || "") +
      (typeof resolvedInput === "string"
        ? resolvedInput
        : JSON.stringify(resolvedInput));
    const estimatedInputTokens = estimateTokens(inputTextForEstimate);
    const worstCaseMicros = computeWorstCaseMicros({
      model,
      estimatedInputTokens,
      maxOutputTokens,
    });

    if (process.env.DRY_RUN === "true") {
      log.info("DRY_RUN chat call skipped", {
        callerLabel,
        model,
        effort,
        estimatedInputTokens,
        maxOutputTokens,
        estimatedWorstCaseUsd: worstCaseMicros / MICRO_PER_USD,
      });
      return {
        text: defaultDryRunText(responseFormat),
        usage: {
          inputTokens: estimatedInputTokens,
          cachedInputTokens: 0,
          outputTokens: 0,
          reasoningTokens: 0,
        },
        costUsd: 0,
        dryRun: true,
      };
    }

    const maxAttempts = retryOnTransient ? 2 : 1;
    let lastError;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const reservation = await governor.reserve({
        runId,
        repoId,
        worstCaseMicros,
        callerLabel,
      });

      try {
        const body = {
          model,
          input: resolvedInput,
          max_output_tokens: maxOutputTokens,
          reasoning: { effort },
          prompt_cache_key: promptCacheKey || callerLabel,
        };

        if (resolvedInstructions) {
          body.instructions = resolvedInstructions;
        }
        if (serviceTier) {
          body.service_tier = serviceTier;
        }
        if (responseFormat) {
          body.text = {
            format:
              responseFormat.type === "json_schema" && responseFormat.strict
                ? {
                    ...responseFormat,
                    schema: stripUnsupportedStrictSchemaKeywords(
                      responseFormat.schema,
                    ),
                  }
                : responseFormat,
          };
        }

        const response = await getSdk().responses.create(body);
        const status = response.status ?? "completed";
        const incompleteReason = response.incomplete_details?.reason ?? null;
        const rawUsage = response.usage ?? {};
        const inputTokens = rawUsage.input_tokens ?? estimatedInputTokens;
        const cachedInputTokens =
          rawUsage.input_tokens_details?.cached_tokens ?? 0;
        const cacheWriteTokens =
          rawUsage.input_tokens_details?.cache_write_tokens ?? 0;
        const cacheWrite12hTokens =
          rawUsage.input_tokens_details?.cache_write_tokens_details
            ?.ttl_12h_tokens ?? 0;
        const cacheWrite30mTokens =
          rawUsage.input_tokens_details?.cache_write_tokens_details
            ?.ttl_30m_tokens ??
          Math.max(0, cacheWriteTokens - cacheWrite12hTokens);
        const outputTokens = rawUsage.output_tokens ?? 0;
        const reasoningTokens =
          rawUsage.output_tokens_details?.reasoning_tokens ?? 0;

        if (status !== "completed") {
          log.warn("OpenAI response incomplete", {
            callerLabel,
            model,
            status,
            incompleteReason,
            outputTokens,
            reasoningTokens,
            maxOutputTokens,
          });
        } else {
          log.debug("OpenAI response usage", {
            callerLabel,
            model,
            status,
            inputTokens,
            cachedInputTokens,
            outputTokens,
            reasoningTokens,
          });
        }

        const actualMicros = computeCostMicros({
          model,
          inputTokens,
          cachedInputTokens,
          cacheWrite30mTokens,
          cacheWrite12hTokens,
          outputTokens,
        });

        await governor.reconcile({
          runId,
          reservedMicros: reservation.reservedMicros,
          actualMicros,
          dayKey: reservation.dayKey,
        });
        await governor.recordSuccess();

        const usage = {
          inputTokens,
          cachedInputTokens,
          outputTokens,
          reasoningTokens,
        };
        const text = response.output_text ?? "";

        if (!bypassCache && redisClient && text && status === "completed") {
          await redisClient.set(
            cacheKey,
            JSON.stringify({ text, usage, status, incompleteReason }),
            "EX",
            RESPONSE_CACHE_TTL_SECONDS,
          );
        }

        return {
          text,
          usage,
          status,
          incompleteReason,
          costUsd: actualMicros / MICRO_PER_USD,
          cachedResponse: false,
        };
      } catch (error) {
        await governor.reconcile({
          runId,
          reservedMicros: reservation.reservedMicros,
          actualMicros: 0,
          dayKey: reservation.dayKey,
        });
        await governor.recordFailure();

        lastError = error;

        if (!isRetryableOpenAIError(error)) {
          if (error instanceof UnrecoverableError) throw error;
          throw new UnrecoverableError(error.message);
        }

        if (attempt < maxAttempts) {
          log.warn("Transient OpenAI error — retrying once", {
            callerLabel,
            attempt,
            status: error.status,
            detail: error.message,
          });
          await sleep(1000 * attempt);
          continue;
        }

        throw error;
      }
    }

    throw lastError;
  }

  async function embed({
    texts,
    model = OPENAI_MODELS.EMBED,
    dimensions = EMBED_DIMENSIONS,
    callerLabel = "rag-embed",
    runId = `embed-${Date.now()}`,
    repoId = "global",
    retryOnTransient = true,
  }) {
    if (process.env.LLM_ENABLED === "false") {
      throw new UnrecoverableError("LLM_ENABLED=false");
    }

    if (!ALLOWED_EMBED_MODELS.has(model)) {
      throw new UnrecoverableError(`Embedding model "${model}" is not allowed`);
    }

    if (!Array.isArray(texts) || texts.length === 0) {
      return { vectors: [], usage: { totalTokens: 0 }, costUsd: 0 };
    }

    if (process.env.FIXTURE_MODE === "true") {
      const fixture = loadFixture({
        callerLabel,
        promptHash: computePromptHash({ model, dimensions, texts }),
        kind: "embed",
      });
      const vectors =
        fixture.vectors ?? texts.map(() => new Float32Array(dimensions));
      return {
        vectors,
        usage: { totalTokens: 0 },
        costUsd: 0,
        fixture: true,
      };
    }

    const estimatedInputTokens = texts.reduce(
      (sum, t) => sum + Math.max(1, estimateTokens(t)),
      0,
    );
    const worstCaseMicros = computeWorstCaseMicros({
      model,
      estimatedInputTokens,
      maxOutputTokens: 0,
    });

    if (process.env.DRY_RUN === "true") {
      log.info("DRY_RUN embed call skipped", {
        callerLabel,
        model,
        count: texts.length,
        estimatedInputTokens,
        estimatedWorstCaseUsd: worstCaseMicros / MICRO_PER_USD,
      });
      return {
        vectors: texts.map(() => new Float32Array(dimensions)),
        usage: { totalTokens: estimatedInputTokens },
        costUsd: 0,
        dryRun: true,
      };
    }

    const maxAttempts = retryOnTransient ? 2 : 1;
    let lastError;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const reservation = await governor.reserve({
        runId,
        repoId,
        worstCaseMicros,
        callerLabel,
      });

      try {
        const response = await getSdk().embeddings.create({
          model,
          input: texts,
          dimensions,
        });

        const totalTokens =
          response.usage?.total_tokens ?? estimatedInputTokens;
        const actualMicros = computeCostMicros({
          model,
          inputTokens: totalTokens,
          outputTokens: 0,
        });

        await governor.reconcile({
          runId,
          reservedMicros: reservation.reservedMicros,
          actualMicros,
          dayKey: reservation.dayKey,
        });
        await governor.recordSuccess();

        const sorted = [...(response.data ?? [])].sort(
          (a, b) => a.index - b.index,
        );
        const vectors = sorted.map((item) => Float32Array.from(item.embedding));

        return {
          vectors,
          usage: { totalTokens },
          costUsd: actualMicros / MICRO_PER_USD,
        };
      } catch (error) {
        await governor.reconcile({
          runId,
          reservedMicros: reservation.reservedMicros,
          actualMicros: 0,
          dayKey: reservation.dayKey,
        });
        await governor.recordFailure();

        lastError = error;

        if (!isRetryableOpenAIError(error)) {
          if (error instanceof UnrecoverableError) throw error;
          throw new UnrecoverableError(error.message);
        }

        if (attempt < maxAttempts) {
          log.warn("Transient OpenAI embedding error — retrying once", {
            callerLabel,
            attempt,
            status: error.status,
            detail: error.message,
          });
          await sleep(1000 * attempt);
          continue;
        }

        throw error;
      }
    }

    throw lastError;
  }

  return { chat, embed };
}

export const openaiClient = createOpenAIClient();
