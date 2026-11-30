import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../utils/redis.js", () => ({
  redis: {
    eval: vi.fn(),
    get: vi.fn(),
    del: vi.fn(),
    exists: vi.fn(),
    ttl: vi.fn(),
  },
}));

const {
  createBudgetGovernor,
  BudgetExhaustedError,
  CircuitOpenError,
  HARD_CAP_MICROS,
  DAILY_CAP_MICROS,
  RUN_CAP_MICROS,
} = await import("../budget.governor.js");

function createFakeRedis() {
  const store = new Map();

  return {
    store,
    async get(key) {
      return store.has(key) ? String(store.get(key)) : null;
    },
    async del(key) {
      return store.delete(key) ? 1 : 0;
    },
    async exists(key) {
      return store.has(key) ? 1 : 0;
    },
    async ttl(key) {
      return store.has(key) ? 900 : -2;
    },
    async eval(script, numKeys, ...rest) {
      const keys = rest.slice(0, numKeys);
      const args = rest.slice(numKeys);

      if (script.includes("CIRCUIT_OPEN")) {
        const [totalKey, dayKey, runKey, circuitKey] = keys;
        const [worst, hardCap, dailyCap, runCap] = args.map(Number);
        if (store.has(circuitKey)) return ["CIRCUIT_OPEN", 900];

        const total = Number(store.get(totalKey) || 0);
        const daily = Number(store.get(dayKey) || 0);
        const run = Number(store.get(runKey) || 0);

        if (total + worst > hardCap) return ["TOTAL_CAP", total];
        if (daily + worst > dailyCap) return ["DAILY_CAP", daily];
        if (run + worst > runCap) return ["RUN_CAP", run];

        store.set(totalKey, total + worst);
        store.set(dayKey, daily + worst);
        store.set(runKey, run + worst);
        return ["OK", total + worst, daily + worst, run + worst];
      }

      if (script.includes("local delta = actual - reserved")) {
        const [totalKey, dayKey, runKey] = keys;
        const [reserved, actual] = args.map(Number);
        const delta = actual - reserved;
        const adjust = (k) => {
          const next = Math.max(0, Number(store.get(k) || 0) + delta);
          store.set(k, next);
          return next;
        };
        return [adjust(totalKey), adjust(dayKey), adjust(runKey)];
      }

      if (script.includes("QUOTA_EXCEEDED")) {
        const [countKey] = keys;
        const [maxCount] = args.map(Number);
        const cur = Number(store.get(countKey) || 0);
        if (cur >= maxCount) return ["QUOTA_EXCEEDED", cur];
        store.set(countKey, cur + 1);
        return ["OK", cur + 1];
      }

      if (
        script.includes("consecutiveFailures") ||
        script.includes("'OPENED'")
      ) {
        const [failuresKey, circuitKey] = keys;
        const [threshold] = args.map(Number);
        const next = Number(store.get(failuresKey) || 0) + 1;
        store.set(failuresKey, next);
        if (next >= threshold) {
          store.set(circuitKey, "1");
          store.delete(failuresKey);
          return ["OPENED", next];
        }
        return ["COUNTED", next];
      }

      throw new Error("Unknown script in fake Redis");
    },
  };
}

describe("budgetGovernor", () => {
  let fakeRedis;
  let governor;

  beforeEach(() => {
    fakeRedis = createFakeRedis();
    governor = createBudgetGovernor(fakeRedis);
  });

  it("reserves worst-case cost and reconciles down to actual usage", async () => {
    const res = await governor.reserve({
      runId: "r1",
      repoId: "repo1",
      worstCaseMicros: 5000,
    });
    expect(res.totalMicros).toBe(5000);

    const rec = await governor.reconcile({
      runId: "r1",
      reservedMicros: 5000,
      actualMicros: 1200,
      dayKey: res.dayKey,
    });
    expect(rec.totalMicros).toBe(1200);
    expect(rec.runMicros).toBe(1200);
  });

  it("blocks when per-run, daily, or hard caps would be exceeded", async () => {
    await expect(
      governor.reserve({
        runId: "r1",
        repoId: "repo1",
        worstCaseMicros: RUN_CAP_MICROS + 1,
      }),
    ).rejects.toThrow(BudgetExhaustedError);

    fakeRedis.store.set("budget:total", HARD_CAP_MICROS - 100);
    await expect(
      governor.reserve({
        runId: "r2",
        repoId: "repo1",
        worstCaseMicros: 200,
      }),
    ).rejects.toThrow(/TOTAL_CAP/);

    fakeRedis.store.set("budget:total", 0);
    const summary = await governor.getSpendSummary();
    expect(summary.hardCapUsd).toBe(1);
    expect(DAILY_CAP_MICROS).toBe(200_000);
  });

  it("enforces max 3 generations per repo per day", async () => {
    await expect(governor.reserveRepoGeneration("repo1")).resolves.toEqual({
      count: 1,
      limit: 3,
    });
    await governor.reserveRepoGeneration("repo1");
    await governor.reserveRepoGeneration("repo1");
    await expect(governor.reserveRepoGeneration("repo1")).rejects.toThrow(
      /REPO_DAILY_QUOTA/,
    );
  });

  it("opens the circuit breaker after 3 consecutive failures and blocks calls", async () => {
    await governor.recordFailure();
    await governor.recordFailure();
    const third = await governor.recordFailure();
    expect(third.status).toBe("OPENED");
    expect(await governor.isCircuitOpen()).toBe(true);

    await expect(
      governor.reserve({
        runId: "r3",
        repoId: "repo1",
        worstCaseMicros: 100,
      }),
    ).rejects.toThrow(CircuitOpenError);
  });
});
