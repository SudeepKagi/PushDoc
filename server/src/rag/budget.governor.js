import { UnrecoverableError } from "bullmq";
import { redis as defaultRedis } from "../utils/redis.js";
import { budgetLog as log } from "../utils/logger.js";

// Hard caps in USD. Total hard cap ($1.00) leaves the remaining $1.00 of the
// $2.00 prepaid budget untouched unless explicitly changed in code.
export const BUDGET_CAPS = {
  hardCapUsd: 1.0,
  dailyCapUsd: 0.2,
  perRunCapUsd: 0.02,
  maxRepoGenerationsPerDay: 3,
  repoCooldownSeconds: 600,
  circuitFailureThreshold: 3,
  circuitPauseSeconds: 900,
};

export const MICRO_PER_USD = 1_000_000;

export const HARD_CAP_MICROS = Math.round(
  BUDGET_CAPS.hardCapUsd * MICRO_PER_USD,
);
export const DAILY_CAP_MICROS = Math.round(
  BUDGET_CAPS.dailyCapUsd * MICRO_PER_USD,
);
export const MAX_EVAL_DAILY_CAP_USD = 0.3;
export const RUN_CAP_MICROS = Math.round(
  BUDGET_CAPS.perRunCapUsd * MICRO_PER_USD,
);

export function isEvalRunId(runId) {
  return typeof runId === "string" && runId.startsWith("eval-");
}

/**
 * Production jobs strictly enforce the $0.20/day cap. Only eval runs (`eval-*`)
 * may honor `EVAL_DAILY_CAP` (clamped at $0.30/day); the $1.00 total hard cap
 * remains invariant for both.
 */
export function resolveDailyCapMicros(runId) {
  if (!isEvalRunId(runId)) return DAILY_CAP_MICROS;
  const envRaw = Number(process.env.EVAL_DAILY_CAP);
  if (Number.isFinite(envRaw) && envRaw > 0) {
    const clampedUsd = Math.min(envRaw, MAX_EVAL_DAILY_CAP_USD);
    return Math.round(clampedUsd * MICRO_PER_USD);
  }
  return DAILY_CAP_MICROS;
}

const DAY_TTL_SECONDS = 36 * 60 * 60;
const RUN_TTL_SECONDS = 60 * 60;
const CIRCUIT_FAILURES_TTL_SECONDS = 20 * 60;

export const KEY_TOTAL = "budget:total";
export const KEY_CIRCUIT_OPEN = "circuit:open";
export const KEY_CIRCUIT_FAILURES = "circuit:failures";

export function dayKeyFor(date = new Date()) {
  return `budget:day:${date.toISOString().slice(0, 10)}`;
}

export function runKeyFor(runId) {
  return `budget:run:${runId}`;
}

export function repoDailyCountKeyFor(repoId, date = new Date()) {
  return `budget:count:repo:${repoId}:day:${date.toISOString().slice(0, 10)}`;
}

export class BudgetExhaustedError extends UnrecoverableError {
  constructor(reason, details = {}) {
    super(`Budget exhausted (${reason})`);
    this.name = "BudgetExhaustedError";
    this.reason = reason;
    this.details = details;
  }
}

export class CircuitOpenError extends UnrecoverableError {
  constructor(ttlSeconds = BUDGET_CAPS.circuitPauseSeconds) {
    super(`LLM circuit breaker is open (${ttlSeconds}s remaining)`);
    this.name = "CircuitOpenError";
    this.ttlSeconds = ttlSeconds;
  }
}

const RESERVE_LUA = `
local totalKey = KEYS[1]
local dayKey = KEYS[2]
local runKey = KEYS[3]
local circuitKey = KEYS[4]

local worst = tonumber(ARGV[1])
local hardCap = tonumber(ARGV[2])
local dailyCap = tonumber(ARGV[3])
local runCap = tonumber(ARGV[4])
local dayTtl = tonumber(ARGV[5])
local runTtl = tonumber(ARGV[6])

if redis.call('EXISTS', circuitKey) == 1 then
  return {'CIRCUIT_OPEN', redis.call('TTL', circuitKey)}
end

local total = tonumber(redis.call('GET', totalKey) or '0')
local daily = tonumber(redis.call('GET', dayKey) or '0')
local run = tonumber(redis.call('GET', runKey) or '0')

if total + worst > hardCap then
  return {'TOTAL_CAP', total}
end
if daily + worst > dailyCap then
  return {'DAILY_CAP', daily}
end
if run + worst > runCap then
  return {'RUN_CAP', run}
end

local nextTotal = redis.call('INCRBY', totalKey, worst)
local nextDaily = redis.call('INCRBY', dayKey, worst)
local nextRun = redis.call('INCRBY', runKey, worst)

redis.call('EXPIRE', dayKey, dayTtl)
redis.call('EXPIRE', runKey, runTtl)

return {'OK', nextTotal, nextDaily, nextRun}
`;

const RECONCILE_LUA = `
local totalKey = KEYS[1]
local dayKey = KEYS[2]
local runKey = KEYS[3]

local reserved = tonumber(ARGV[1])
local actual = tonumber(ARGV[2])
local dayTtl = tonumber(ARGV[3])
local runTtl = tonumber(ARGV[4])

local delta = actual - reserved

local function adjust(key, ttl)
  local cur = tonumber(redis.call('GET', key) or '0')
  local updated = cur + delta
  if updated < 0 then updated = 0 end
  redis.call('SET', key, updated)
  if ttl > 0 then
    redis.call('EXPIRE', key, ttl)
  end
  return updated
end

local nextTotal = adjust(totalKey, 0)
local nextDaily = adjust(dayKey, dayTtl)
local nextRun = adjust(runKey, runTtl)

return {nextTotal, nextDaily, nextRun}
`;

const REPO_QUOTA_LUA = `
local countKey = KEYS[1]
local maxCount = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])

local current = tonumber(redis.call('GET', countKey) or '0')
if current >= maxCount then
  return {'QUOTA_EXCEEDED', current}
end

local nextCount = redis.call('INCR', countKey)
redis.call('EXPIRE', countKey, ttl)
return {'OK', nextCount}
`;

const RECORD_FAILURE_LUA = `
local failuresKey = KEYS[1]
local circuitKey = KEYS[2]
local threshold = tonumber(ARGV[1])
local failTtl = tonumber(ARGV[2])
local pauseTtl = tonumber(ARGV[3])

local count = redis.call('INCR', failuresKey)
redis.call('EXPIRE', failuresKey, failTtl)

if count >= threshold then
  redis.call('SET', circuitKey, '1', 'EX', pauseTtl)
  redis.call('DEL', failuresKey)
  return {'OPENED', count}
end

return {'COUNTED', count}
`;

export function createBudgetGovernor(redisClient = defaultRedis) {
  /**
   * Atomically reserve worst-case call cost before invoking OpenAI.
   * Throws BudgetExhaustedError or CircuitOpenError (both UnrecoverableError).
   */
  async function reserve({
    runId,
    repoId,
    worstCaseMicros,
    callerLabel = "unknown",
  }) {
    if (!runId) {
      throw new Error("budgetGovernor.reserve requires a runId");
    }

    const worst = Math.max(0, Math.ceil(Number(worstCaseMicros) || 0));
    const dayKey = dayKeyFor();
    const runKey = runKeyFor(runId);
    const effectiveDailyCapMicros = resolveDailyCapMicros(runId);

    const result = await redisClient.eval(
      RESERVE_LUA,
      4,
      KEY_TOTAL,
      dayKey,
      runKey,
      KEY_CIRCUIT_OPEN,
      worst,
      HARD_CAP_MICROS,
      effectiveDailyCapMicros,
      RUN_CAP_MICROS,
      DAY_TTL_SECONDS,
      RUN_TTL_SECONDS,
    );

    const [status, value] = Array.isArray(result) ? result : [result, 0];

    if (status === "CIRCUIT_OPEN") {
      log.warn("Circuit breaker blocked LLM call", {
        runId,
        repoId,
        callerLabel,
        ttlSeconds: Number(value),
      });
      throw new CircuitOpenError(Number(value));
    }

    if (
      status === "TOTAL_CAP" ||
      status === "DAILY_CAP" ||
      status === "RUN_CAP"
    ) {
      log.warn("Budget cap reached — blocking LLM call", {
        cap: status,
        currentUsd: Number(value) / MICRO_PER_USD,
        requestedUsd: worst / MICRO_PER_USD,
        runId,
        repoId,
        callerLabel,
      });
      throw new BudgetExhaustedError(status, {
        currentMicros: Number(value),
        requestedMicros: worst,
        runId,
        repoId,
      });
    }

    if (status !== "OK") {
      throw new Error(`Unexpected budget reserve result: ${status}`);
    }

    log.debug("Budget reserved", {
      runId,
      repoId,
      callerLabel,
      reservedUsd: worst / MICRO_PER_USD,
    });

    return {
      reservedMicros: worst,
      dayKey,
      runKey,
      totalMicros: Number(result[1]),
      dailyMicros: Number(result[2]),
      runMicros: Number(result[3]),
    };
  }

  /**
   * Reconcile a prior reservation with actual usage (or actualMicros=0 on failure).
   */
  async function reconcile({ runId, reservedMicros, actualMicros, dayKey }) {
    if (!runId) {
      throw new Error("budgetGovernor.reconcile requires a runId");
    }

    const reserved = Math.max(0, Math.ceil(Number(reservedMicros) || 0));
    const actual = Math.max(0, Math.ceil(Number(actualMicros) || 0));
    const resolvedDayKey = dayKey || dayKeyFor();
    const runKey = runKeyFor(runId);

    const [nextTotal, nextDaily, nextRun] = await redisClient.eval(
      RECONCILE_LUA,
      3,
      KEY_TOTAL,
      resolvedDayKey,
      runKey,
      reserved,
      actual,
      DAY_TTL_SECONDS,
      RUN_TTL_SECONDS,
    );

    log.debug("Budget reconciled", {
      runId,
      reservedUsd: reserved / MICRO_PER_USD,
      actualUsd: actual / MICRO_PER_USD,
      totalUsd: Number(nextTotal) / MICRO_PER_USD,
    });

    return {
      totalMicros: Number(nextTotal),
      dailyMicros: Number(nextDaily),
      runMicros: Number(nextRun),
    };
  }

  /**
   * Atomically verify and increment the per-repo daily generation quota (max 3/day).
   */
  async function reserveRepoGeneration(repoId) {
    const key = repoDailyCountKeyFor(repoId);
    const [status, value] = await redisClient.eval(
      REPO_QUOTA_LUA,
      1,
      key,
      BUDGET_CAPS.maxRepoGenerationsPerDay,
      DAY_TTL_SECONDS,
    );

    if (status === "QUOTA_EXCEEDED") {
      log.warn("Repo daily generation quota reached", {
        repoId,
        count: Number(value),
        limit: BUDGET_CAPS.maxRepoGenerationsPerDay,
      });
      throw new BudgetExhaustedError("REPO_DAILY_QUOTA", {
        repoId,
        count: Number(value),
        limit: BUDGET_CAPS.maxRepoGenerationsPerDay,
      });
    }

    return {
      count: Number(value),
      limit: BUDGET_CAPS.maxRepoGenerationsPerDay,
    };
  }

  async function isCircuitOpen() {
    const exists = await redisClient.exists(KEY_CIRCUIT_OPEN);
    return exists === 1;
  }

  async function recordFailure() {
    const [status, count] = await redisClient.eval(
      RECORD_FAILURE_LUA,
      2,
      KEY_CIRCUIT_FAILURES,
      KEY_CIRCUIT_OPEN,
      BUDGET_CAPS.circuitFailureThreshold,
      CIRCUIT_FAILURES_TTL_SECONDS,
      BUDGET_CAPS.circuitPauseSeconds,
    );

    if (status === "OPENED") {
      log.error("LLM circuit breaker opened", {
        consecutiveFailures: Number(count),
        pauseSeconds: BUDGET_CAPS.circuitPauseSeconds,
      });
    }

    return { status, count: Number(count) };
  }

  async function recordSuccess() {
    await redisClient.del(KEY_CIRCUIT_FAILURES);
  }

  async function getSpendSummary({ evalMode = false } = {}) {
    const dayKey = dayKeyFor();
    const [totalRaw, dayRaw, circuitRaw] = await Promise.all([
      redisClient.get(KEY_TOTAL),
      redisClient.get(dayKey),
      redisClient.ttl(KEY_CIRCUIT_OPEN),
    ]);

    const totalMicros = Number(totalRaw || 0);
    const dailyMicros = Number(dayRaw || 0);
    const dailyCapMicros = evalMode
      ? resolveDailyCapMicros("eval-summary")
      : DAILY_CAP_MICROS;

    return {
      totalUsd: totalMicros / MICRO_PER_USD,
      todayUsd: dailyMicros / MICRO_PER_USD,
      hardCapUsd: BUDGET_CAPS.hardCapUsd,
      dailyCapUsd: dailyCapMicros / MICRO_PER_USD,
      perRunCapUsd: BUDGET_CAPS.perRunCapUsd,
      remainingHardCapUsd: Math.max(
        0,
        (HARD_CAP_MICROS - totalMicros) / MICRO_PER_USD,
      ),
      remainingDailyCapUsd: Math.max(
        0,
        (dailyCapMicros - dailyMicros) / MICRO_PER_USD,
      ),
      circuitOpen: circuitRaw > 0,
      circuitTtlSeconds: circuitRaw > 0 ? circuitRaw : 0,
    };
  }

  return {
    reserve,
    reconcile,
    reserveRepoGeneration,
    isCircuitOpen,
    recordFailure,
    recordSuccess,
    getSpendSummary,
  };
}

export const budgetGovernor = createBudgetGovernor(defaultRedis);
