import { describe, it, expect, vi, beforeEach } from "vitest";
import crypto from "node:crypto";

vi.mock("../../services/convex.service.js", () => ({
  liveUpdate: vi.fn(),
}));

const userFindById = vi.fn();
vi.mock("../../schema/user.schema.js", () => ({
  default: { findById: (...args) => userFindById(...args) },
}));

const activeRepoFindOne = vi.fn();
const activeRepoFind = vi.fn();
const activeRepoUpdateOne = vi.fn();
vi.mock("../../schema/activeRepo.js", () => ({
  default: {
    findOne: (...args) => activeRepoFindOne(...args),
    find: (...args) => activeRepoFind(...args),
    updateOne: (...args) => activeRepoUpdateOne(...args),
  },
}));

const readmeQueueAdd = vi.fn();
const cleanUpQueueAdd = vi.fn();
vi.mock("../../utils/git.worker.js", () => ({
  readmeQueue: { add: (...args) => readmeQueueAdd(...args) },
  cleanUpQueue: { add: (...args) => cleanUpQueueAdd(...args) },
}));

const enqueueFullIngest = vi.fn().mockResolvedValue({});
vi.mock("../../jobs/ingest.queue.js", () => ({
  enqueueFullIngest: (...args) => enqueueFullIngest(...args),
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

const githubGet = vi.fn();
const githubPost = vi.fn();
const githubDelete = vi.fn();
vi.mock("../../utils/githubApiClient.js", () => ({
  GITHUB_API_BASE: "https://api.github.com",
  githubGet: (...args) => githubGet(...args),
  githubPost: (...args) => githubPost(...args),
  githubDelete: (...args) => githubDelete(...args),
}));

const redisDel = vi.fn();
const redisGet = vi.fn();
const redisSet = vi.fn().mockResolvedValue("OK");
const redisTtl = vi.fn().mockResolvedValue(300);
vi.mock("../../utils/redis.js", () => ({
  redis: {
    del: (...args) => redisDel(...args),
    get: (...args) => redisGet(...args),
    set: (...args) => redisSet(...args),
    ttl: (...args) => redisTtl(...args),
  },
  ingestConnection: {},
}));

const decrypt = vi.fn(() => "decrypted-token");
vi.mock("../oauthcontroller.js", () => ({
  decrypt: (...args) => decrypt(...args),
}));

const {
  verifyGithubSignature,
  getGithubRepos,
  addRepoActivity,
  githubWebhookHandler,
} = await import("../github.controller.js");

function mockRes() {
  const res = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  res.send = vi.fn().mockReturnValue(res);
  return res;
}

function signedBody(payload, secret = process.env.GITHUB_WEBHOOK_SECRET) {
  const body = Buffer.from(JSON.stringify(payload));
  const digest =
    "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
  return { body, digest };
}

describe("verifyGithubSignature", () => {
  it("rejects a non-Buffer body", () => {
    expect(verifyGithubSignature({ body: "{}", headers: {} })).toBe(false);
  });

  it("rejects a missing signature header", () => {
    expect(
      verifyGithubSignature({ body: Buffer.from("{}"), headers: {} }),
    ).toBe(false);
  });

  it("rejects a signature computed with the wrong secret", () => {
    const { body } = signedBody({ a: 1 }, "wrong-secret");
    expect(
      verifyGithubSignature({
        body,
        headers: { "x-hub-signature-256": "sha256=deadbeef" },
      }),
    ).toBe(false);
  });

  it("accepts a signature computed with the real webhook secret", () => {
    const { body, digest } = signedBody({ a: 1 });
    expect(
      verifyGithubSignature({
        body,
        headers: { "x-hub-signature-256": digest },
      }),
    ).toBe(true);
  });
});

describe("getGithubRepos", () => {
  beforeEach(() => {
    userFindById.mockReset();
    githubGet.mockReset();
    activeRepoFind.mockReset();
  });

  it("404s when the user has no stored GitHub access token", async () => {
    userFindById.mockResolvedValue(null);
    const res = mockRes();

    await getGithubRepos({ userId: "u1" }, res);

    expect(res.status).toHaveBeenCalledWith(404);
  });

  it("lists non-fork, push-capable repos and marks which are already active", async () => {
    userFindById.mockResolvedValue({ githubAccessToken: { iv: "i" } });
    githubGet.mockResolvedValue({
      data: [
        {
          id: 1,
          name: "a",
          full_name: "o/a",
          private: false,
          owner: { login: "o" },
          default_branch: "main",
          fork: false,
          permissions: { push: true, admin: true },
        },
        {
          id: 2,
          name: "forked",
          full_name: "o/forked",
          fork: true,
          permissions: { push: true },
        },
        {
          id: 3,
          name: "no-push",
          full_name: "o/no-push",
          fork: false,
          permissions: { push: false },
        },
      ],
    });
    activeRepoFind.mockResolvedValue([{ repoId: 1, active: true }]);

    const res = mockRes();
    await getGithubRepos({ userId: "u1" }, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const { reposData } = res.json.mock.calls[0][0];
    expect(reposData).toHaveLength(1);
    expect(reposData[0]).toMatchObject({
      id: 1,
      activated: true,
      canActivate: true,
    });
  });
});

describe("addRepoActivity", () => {
  beforeEach(() => {
    userFindById.mockReset();
    activeRepoFindOne.mockReset();
    githubPost.mockReset();
    githubGet.mockReset();
    readmeQueueAdd.mockReset();
    redisDel.mockReset();
  });

  it("rejects a request missing required repository fields", async () => {
    const res = mockRes();
    await addRepoActivity({ body: {}, userId: "u1" }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("400s when the repository is already active", async () => {
    userFindById.mockResolvedValue({ githubAccessToken: { iv: "i" } });
    activeRepoFindOne.mockResolvedValue({ active: true });

    const res = mockRes();
    await addRepoActivity(
      {
        body: {
          repoId: 1,
          repoName: "a",
          repoFullName: "o/a",
          repoOwner: "o",
          defaultBranch: "main",
        },
        userId: "u1",
      },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(400);
  });
});

describe("githubWebhookHandler", () => {
  beforeEach(() => {
    activeRepoFindOne.mockReset();
    readmeQueueAdd.mockReset();
    redisGet.mockReset();
    redisSet.mockReset();
    redisSet.mockResolvedValue("OK");
    redisTtl.mockReset();
    redisTtl.mockResolvedValue(300);
  });

  function pushRequest(payload, headers = {}) {
    const { body, digest } = signedBody(payload);
    return {
      body,
      headers: {
        "x-hub-signature-256": digest,
        "x-github-event": "push",
        ...headers,
      },
    };
  }

  it("401s on an invalid signature", async () => {
    const res = mockRes();
    await githubWebhookHandler({ body: Buffer.from("{}"), headers: {} }, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it("ignores duplicate delivery IDs", async () => {
    redisSet.mockResolvedValueOnce(null);
    const req = pushRequest({}, { "x-github-delivery": "deliv-1" });
    const res = mockRes();
    await githubWebhookHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.send).toHaveBeenCalledWith("Duplicate delivery ignored");
    expect(readmeQueueAdd).not.toHaveBeenCalled();
  });

  it("ignores non-push events", async () => {
    const req = pushRequest({}, { "x-github-event": "issues" });
    const res = mockRes();
    await githubWebhookHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.send).toHaveBeenCalledWith("Event ignored");
  });

  it("no-ops when the repository is not active", async () => {
    activeRepoFindOne.mockResolvedValue(null);
    const req = pushRequest({
      repository: { id: 1 },
      after: "sha1",
      ref: "refs/heads/main",
    });
    const res = mockRes();
    await githubWebhookHandler(req, res);
    expect(res.send).toHaveBeenCalledWith("Repo not active");
  });

  it("ignores a push to a non-default branch", async () => {
    activeRepoFindOne.mockResolvedValue({ defaultBranch: "main" });
    const req = pushRequest({
      repository: { id: 1 },
      after: "sha1",
      ref: "refs/heads/feature",
    });
    const res = mockRes();
    await githubWebhookHandler(req, res);
    expect(res.send).toHaveBeenCalledWith("Non-default branch ignored");
    expect(readmeQueueAdd).not.toHaveBeenCalled();
  });

  it("ignores a bot commit carrying the auto-update marker", async () => {
    activeRepoFindOne.mockResolvedValue({ defaultBranch: "main" });
    const req = pushRequest({
      repository: { id: 1 },
      after: "sha1",
      ref: "refs/heads/main",
      head_commit: { message: "auto-update README" },
    });
    const res = mockRes();
    await githubWebhookHandler(req, res);
    expect(res.send).toHaveBeenCalledWith("Bot commit ignored");
  });

  it("ignores a bot pusher account or pushdoc/readme marker", async () => {
    activeRepoFindOne.mockResolvedValue({ defaultBranch: "main" });
    const req = pushRequest({
      repository: { id: 1 },
      after: "sha1",
      ref: "refs/heads/main",
      sender: { type: "Bot" },
      head_commit: { message: "docs update" },
    });
    const res = mockRes();
    await githubWebhookHandler(req, res);
    expect(res.send).toHaveBeenCalledWith("Bot commit ignored");
    expect(readmeQueueAdd).not.toHaveBeenCalled();
  });

  it("ignores a README-only push", async () => {
    activeRepoFindOne.mockResolvedValue({ defaultBranch: "main" });
    const req = pushRequest({
      repository: { id: 1 },
      after: "sha2",
      ref: "refs/heads/main",
      head_commit: {
        message: "docs: tweak typo",
        added: [],
        modified: ["README.md"],
        removed: [],
      },
    });
    const res = mockRes();
    await githubWebhookHandler(req, res);
    expect(res.send).toHaveBeenCalledWith("README-only push ignored");
    expect(readmeQueueAdd).not.toHaveBeenCalled();
  });

  it("skips a commit that was already processed", async () => {
    activeRepoFindOne.mockResolvedValue({
      defaultBranch: "main",
      lastProcessedSha: "sha1",
    });
    const req = pushRequest({
      repository: { id: 1 },
      after: "sha1",
      ref: "refs/heads/main",
    });
    const res = mockRes();
    await githubWebhookHandler(req, res);
    expect(res.send).toHaveBeenCalledWith("Already processed");
    expect(readmeQueueAdd).not.toHaveBeenCalled();
  });

  it("queues README generation for a new commit on the default branch", async () => {
    const activeRepo = {
      userId: "u1",
      repoId: 1,
      repoName: "a",
      repoFullName: "o/a",
      repoOwner: "o",
      defaultBranch: "main",
      lastProcessedSha: "old-sha",
      save: vi.fn().mockResolvedValue(undefined),
    };
    activeRepoFindOne.mockResolvedValue(activeRepo);

    const req = pushRequest({
      repository: { id: 1 },
      after: "new-sha",
      ref: "refs/heads/main",
    });
    const res = mockRes();
    await githubWebhookHandler(req, res);

    expect(readmeQueueAdd).toHaveBeenCalledWith(
      "generate-readme",
      expect.objectContaining({ commitSha: "new-sha", repoId: 1 }),
      expect.objectContaining({
        jobId: "1:new-sha",
        attempts: 2,
      }),
    );
    expect(activeRepo.lastProcessedSha).toBe("new-sha");
    expect(activeRepo.save).toHaveBeenCalled();
    expect(res.send).toHaveBeenCalledWith("Webhook processed");
  });

  it("defers rapid pushes during the 10-min cooldown and records latest SHA", async () => {
    const activeRepo = {
      userId: "u1",
      repoId: 1,
      repoName: "a",
      repoFullName: "o/a",
      repoOwner: "o",
      defaultBranch: "main",
      lastProcessedSha: "sha1",
      save: vi.fn().mockResolvedValue(undefined),
    };
    activeRepoFindOne.mockResolvedValue(activeRepo);
    redisSet.mockResolvedValueOnce(null).mockResolvedValueOnce("OK");
    redisGet.mockResolvedValueOnce("win-123");
    redisTtl.mockResolvedValueOnce(400);

    const req = pushRequest({
      repository: { id: 1 },
      after: "sha2",
      ref: "refs/heads/main",
    });
    const res = mockRes();
    await githubWebhookHandler(req, res);

    expect(redisSet).toHaveBeenCalledWith(
      "cooldown:latest:1",
      "sha2",
      "EX",
      900,
    );
    expect(readmeQueueAdd).toHaveBeenCalledWith(
      "generate-readme",
      expect.objectContaining({ commitSha: "sha2", isCooldownFlush: true }),
      expect.objectContaining({
        jobId: "cooldown:1:win-123",
        delay: 400000,
        attempts: 2,
      }),
    );
    expect(res.send).toHaveBeenCalledWith(
      "Cooldown active — latest commit queued",
    );
  });
});
