import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import crypto from "node:crypto";

vi.mock("../../services/convex.service.js", () => ({
  liveUpdate: vi.fn(),
}));

const activeRepoFindOne = vi.fn();
vi.mock("../../schema/activeRepo.js", () => ({
  default: {
    findOne: (...args) => activeRepoFindOne(...args),
    find: vi.fn(),
    updateOne: vi.fn(),
  },
}));

const readmeQueueAdd = vi.fn();
vi.mock("../../utils/git.worker.js", () => ({
  readmeQueue: { add: (...args) => readmeQueueAdd(...args) },
  cleanUpQueue: { add: vi.fn() },
}));

vi.mock("../../jobs/ingest.queue.js", () => ({
  enqueueFullIngest: vi.fn().mockResolvedValue({}),
}));

vi.mock("../../rag/qdrant.client.js", () => ({
  qdrantService: { deleteCollection: vi.fn().mockResolvedValue(true) },
}));

vi.mock("../../rag/symbol.graph.js", () => ({
  clearRepoGraphData: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../schema/repoChunk.schema.js", () => ({
  default: { deleteMany: vi.fn().mockResolvedValue({ deletedCount: 0 }) },
}));

// In-memory Redis backing so SET NX, GET, TTL, DEL behave faithfully across requests
const kvStore = new Map();
const redisMock = {
  get: vi.fn(async (key) => kvStore.get(key) ?? null),
  set: vi.fn(async (key, val, ...args) => {
    const hasNx = args.includes("NX");
    if (hasNx && kvStore.has(key)) return null;
    kvStore.set(key, String(val));
    return "OK";
  }),
  ttl: vi.fn(async (key) => (kvStore.has(key) ? 450 : -2)),
  del: vi.fn(async (key) => (kvStore.delete(key) ? 1 : 0)),
};

vi.mock("../../utils/redis.js", () => ({
  redis: redisMock,
  ingestConnection: {},
}));

const { githubWebhookHandler } = await import("../github.controller.js");

function signPayload(
  payload,
  secret = process.env.GITHUB_WEBHOOK_SECRET || "test-secret",
) {
  const rawBody = Buffer.from(JSON.stringify(payload), "utf8");
  const sig =
    "sha256=" +
    crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  return { rawBody, sig };
}

function buildActiveRepo(overrides = {}) {
  return {
    userId: "user-1",
    repoId: 4242,
    repoName: "loop-test-repo",
    repoFullName: "owner/loop-test-repo",
    repoOwner: "owner",
    defaultBranch: "main",
    lastProcessedSha: "prev-sha-000",
    save: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("webhook loop-breaker integration (Express raw body + signed payloads)", () => {
  let server;
  let baseUrl;
  const origSecret = process.env.GITHUB_WEBHOOK_SECRET;

  beforeEach(async () => {
    process.env.GITHUB_WEBHOOK_SECRET = origSecret || "test-webhook-secret-123";
    kvStore.clear();
    vi.clearAllMocks();
    activeRepoFindOne.mockResolvedValue(buildActiveRepo());

    const app = express();
    app.post(
      "/api/github/webhookhandler",
      express.raw({ type: "application/json" }),
      githubWebhookHandler,
    );

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterEach(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
    if (origSecret === undefined) delete process.env.GITHUB_WEBHOOK_SECRET;
    else process.env.GITHUB_WEBHOOK_SECRET = origSecret;
  });

  async function postWebhook({
    payload,
    deliveryId = "deliv-1",
    secret,
    signatureOverride,
  }) {
    const { rawBody, sig } = signPayload(
      payload,
      secret || process.env.GITHUB_WEBHOOK_SECRET,
    );
    const res = await fetch(`${baseUrl}/api/github/webhookhandler`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-github-event": "push",
        "x-github-delivery": deliveryId,
        "x-hub-signature-256": signatureOverride ?? sig,
      },
      body: rawBody,
    });
    return { status: res.status, text: await res.text() };
  }

  it("1. rejects bad HMAC signature with 401 and enqueues nothing", async () => {
    const payload = {
      repository: { id: 4242 },
      ref: "refs/heads/main",
      after: "sha-bad-hmac",
      head_commit: {
        message: "feat: real change",
        added: ["src/a.js"],
        modified: [],
        removed: [],
      },
    };

    const res = await postWebhook({
      payload,
      deliveryId: "deliv-bad-hmac",
      secret: "wrong-signing-secret",
    });

    expect(res.status).toBe(401);
    expect(res.text).toBe("Invalid signature");
    expect(readmeQueueAdd).not.toHaveBeenCalled();
  });

  it("2. ignores bot-authored commit (Bot sender / [bot] pusher)", async () => {
    const payload = {
      repository: { id: 4242 },
      ref: "refs/heads/main",
      after: "sha-bot-author",
      sender: { type: "Bot", login: "dependabot[bot]" },
      pusher: { name: "dependabot[bot]" },
      head_commit: {
        message: "chore(deps): bump vitest",
        author: { name: "dependabot[bot]", username: "dependabot[bot]" },
        added: [],
        modified: ["package.json"],
        removed: [],
      },
    };

    const res = await postWebhook({ payload, deliveryId: "deliv-bot-1" });
    expect(res.status).toBe(200);
    expect(res.text).toBe("Bot commit ignored");
    expect(readmeQueueAdd).not.toHaveBeenCalled();
  });

  it("3. ignores PushDoc marker commits ([skip ci] / auto-update README / pushdoc/readme)", async () => {
    const payload = {
      repository: { id: 4242 },
      ref: "refs/heads/main",
      after: "sha-pushdoc-marker",
      pusher: { name: "owner" },
      head_commit: {
        message: "chore: auto-update README via PushDoc [skip ci]",
        added: [],
        modified: ["README.md"],
        removed: [],
      },
    };

    const res = await postWebhook({ payload, deliveryId: "deliv-marker-1" });
    expect(res.status).toBe(200);
    expect(res.text).toBe("Bot commit ignored");
    expect(readmeQueueAdd).not.toHaveBeenCalled();
  });

  it("4. ignores README-only push from human author", async () => {
    const payload = {
      repository: { id: 4242 },
      ref: "refs/heads/main",
      after: "sha-readme-only",
      pusher: { name: "human-dev" },
      head_commit: {
        message: "docs: fix typo in installation section",
        added: [],
        modified: ["README.md"],
        removed: [],
      },
      commits: [{ added: [], modified: ["README.md"], removed: [] }],
    };

    const res = await postWebhook({ payload, deliveryId: "deliv-readme-1" });
    expect(res.status).toBe(200);
    expect(res.text).toBe("README-only push ignored");
    expect(readmeQueueAdd).not.toHaveBeenCalled();
  });

  it("5. ignores push to a non-default branch", async () => {
    const payload = {
      repository: { id: 4242 },
      ref: "refs/heads/feat/experimental",
      after: "sha-branch-1",
      head_commit: {
        message: "feat: wip branch",
        added: ["src/exp.js"],
        modified: [],
        removed: [],
      },
    };

    const res = await postWebhook({ payload, deliveryId: "deliv-branch-1" });
    expect(res.status).toBe(200);
    expect(res.text).toBe("Non-default branch ignored");
    expect(readmeQueueAdd).not.toHaveBeenCalled();
  });

  it("6. ignores duplicate X-GitHub-Delivery after initial accepted delivery", async () => {
    const payload = {
      repository: { id: 4242 },
      ref: "refs/heads/main",
      after: "sha-first-1",
      head_commit: {
        message: "feat: initial webhook",
        added: ["src/app.js"],
        modified: [],
        removed: [],
      },
    };

    const first = await postWebhook({ payload, deliveryId: "deliv-dup-99" });
    expect(first.status).toBe(200);
    expect(first.text).toBe("Webhook processed");
    expect(readmeQueueAdd).toHaveBeenCalledTimes(1);

    const replay = await postWebhook({ payload, deliveryId: "deliv-dup-99" });
    expect(replay.status).toBe(200);
    expect(replay.text).toBe("Duplicate delivery ignored");
    expect(readmeQueueAdd).toHaveBeenCalledTimes(1);
  });

  it("7. enforces 10-minute cooldown across rapid pushes and lets latest SHA win", async () => {
    const repo = buildActiveRepo();
    activeRepoFindOne.mockResolvedValue(repo);

    const first = await postWebhook({
      deliveryId: "deliv-cool-1",
      payload: {
        repository: { id: 4242 },
        ref: "refs/heads/main",
        after: "sha-cool-1",
        head_commit: {
          message: "feat: commit 1",
          added: ["src/one.js"],
          modified: [],
          removed: [],
        },
      },
    });
    expect(first.status).toBe(200);
    expect(first.text).toBe("Webhook processed");

    const second = await postWebhook({
      deliveryId: "deliv-cool-2",
      payload: {
        repository: { id: 4242 },
        ref: "refs/heads/main",
        after: "sha-cool-2",
        head_commit: {
          message: "feat: commit 2",
          added: ["src/two.js"],
          modified: [],
          removed: [],
        },
      },
    });
    expect(second.status).toBe(200);
    expect(second.text).toBe("Cooldown active — latest commit queued");
    expect(kvStore.get("cooldown:latest:4242")).toBe("sha-cool-2");
    expect(readmeQueueAdd).toHaveBeenCalledTimes(2);
    expect(readmeQueueAdd.mock.calls[1][1]).toMatchObject({
      commitSha: "sha-cool-2",
      isCooldownFlush: true,
    });
    expect(readmeQueueAdd.mock.calls[1][2]).toMatchObject({
      delay: 450_000,
    });
  });
});
