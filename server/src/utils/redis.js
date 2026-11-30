import IORedis from "ioredis";
import { redisLog } from "./logger.js";

const isTestEnv = Boolean(
  process.env.VITEST || process.env.NODE_ENV === "test",
);

// Ensure .env is loaded before IORedis connects when invoked from any ESM CLI
// script whose static imports hoist ahead of `await import("dotenv/config")`.
if (!isTestEnv && !process.env.REDIS_URL && !process.env.REDIS_HOST) {
  await import("dotenv/config");
}

const REDIS_OPTIONS = {
  maxRetriesPerRequest: null,
  ...(isTestEnv ? { lazyConnect: true, enableOfflineQueue: false } : {}),
};

function createRedisClient() {
  const client = process.env.REDIS_URL
    ? new IORedis(process.env.REDIS_URL, REDIS_OPTIONS)
    : new IORedis({
        host: process.env.REDIS_HOST || "localhost",
        port: Number(process.env.REDIS_PORT || 6379),
        password: process.env.REDIS_PASSWORD,
        username: process.env.REDIS_USERNAME || "default",
        ...REDIS_OPTIONS,
      });

  client.on("error", (err) => {
    if (!isTestEnv) {
      redisLog.warn("Redis client error", {
        detail: err.message || err.code || String(err),
      });
    }
  });

  return client;
}

// Analytics cache + budget governor client
export const redis = createRedisClient();

// readme-generation + cleanup queues/workers
export const readmeConnection = createRedisClient();

// email-broadcast queue/worker
export const emailConnection = createRedisClient();

// rag-ingest queue/worker
export const ingestConnection = createRedisClient();

export async function closeAllRedisConnections() {
  await Promise.allSettled([
    redis.quit(),
    readmeConnection.quit(),
    emailConnection.quit(),
    ingestConnection.quit(),
  ]);
}
