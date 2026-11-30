import { describe, it, expect, vi, beforeEach } from "vitest";

const activeRepoFindOne = vi.fn();
const activeRepoUpdateOne = vi.fn();
vi.mock("../../schema/activeRepo.js", () => ({
  default: {
    findOne: (...args) => activeRepoFindOne(...args),
    updateOne: (...args) => activeRepoUpdateOne(...args),
  },
}));

const userFindById = vi.fn();
vi.mock("../../schema/user.schema.js", () => ({
  default: { findById: (...args) => userFindById(...args) },
}));

const repoChunkDeleteMany = vi.fn();
const repoChunkBulkWrite = vi.fn();
const repoChunkDistinct = vi.fn();
vi.mock("../../schema/repoChunk.schema.js", () => ({
  default: {
    deleteMany: (...args) => repoChunkDeleteMany(...args),
    bulkWrite: (...args) => repoChunkBulkWrite(...args),
    distinct: (...args) => repoChunkDistinct(...args),
  },
}));

const symbolEdgeDeleteMany = vi.fn();
const symbolEdgeInsertMany = vi.fn();
vi.mock("../../schema/symbolEdge.schema.js", () => ({
  default: {
    deleteMany: (...args) => symbolEdgeDeleteMany(...args),
    insertMany: (...args) => symbolEdgeInsertMany(...args),
  },
}));

const symbolDefDeleteMany = vi.fn();
const symbolDefBulkWrite = vi.fn();
vi.mock("../../schema/symbolDef.schema.js", () => ({
  default: {
    deleteMany: (...args) => symbolDefDeleteMany(...args),
    bulkWrite: (...args) => symbolDefBulkWrite(...args),
  },
}));

vi.mock("../../utils/crypto.js", () => ({
  decrypt: vi.fn(() => "token-123"),
}));

const getRepoTree = vi.fn();
const getFileContent = vi.fn();
vi.mock("../../services/github.service.js", () => ({
  getRepoTree: (...args) => getRepoTree(...args),
  getFileContent: (...args) => getFileContent(...args),
  getFileLanguage: (p) => (p.endsWith(".js") ? "javascript" : "text"),
}));

const embedChunks = vi.fn();
vi.mock("../../rag/embedder.js", () => ({
  embedder: { embedChunks: (...args) => embedChunks(...args) },
}));

const ensureCollection = vi.fn();
const upsertChunks = vi.fn();
const deleteByFile = vi.fn();
vi.mock("../../rag/qdrant.client.js", () => ({
  qdrantService: {
    ensureCollection: (...args) => ensureCollection(...args),
    upsertChunks: (...args) => upsertChunks(...args),
    deleteByFile: (...args) => deleteByFile(...args),
  },
  collectionNameForRepo: (id) => `repo-${id}`,
}));

const enqueueFullIngest = vi.fn();
vi.mock("../ingest.queue.js", () => ({
  enqueueFullIngest: (...args) => enqueueFullIngest(...args),
}));

const invalidateBm25Cache = vi.fn();
vi.mock("../../rag/bm25.js", () => ({
  invalidateBm25Cache: (...args) => invalidateBm25Cache(...args),
}));

vi.mock("../../utils/redis.js", () => ({
  redis: { del: vi.fn() },
  ingestConnection: {},
}));

const { runFullIngest, runIncrementalIngest } =
  await import("../ingest.worker.js");

describe("ingest.worker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("runs full ingest, skips secrets, embeds chunks, upserts to Qdrant and MongoDB, and marks repo ready", async () => {
    activeRepoFindOne.mockResolvedValue({ _id: "ar1", repoId: 99 });
    userFindById.mockResolvedValue({
      githubAccessToken: { iv: "a", content: "b", tag: "c" },
    });
    getRepoTree.mockResolvedValue({
      sha: "tree-sha",
      tree: [
        { type: "blob", path: "src/index.js", size: 120 },
        { type: "blob", path: ".env", size: 50 },
        { type: "blob", path: "src/secret.js", size: 80 },
      ],
    });
    getFileContent.mockImplementation(async (_t, _o, _r, filePath) => {
      if (filePath === "src/index.js") {
        return {
          path: "src/index.js",
          sha: "s1",
          content:
            'import { helper } from "./helper";\nexport function main() { return helper(); }',
        };
      }
      if (filePath === "src/secret.js") {
        return {
          path: "src/secret.js",
          sha: "s2",
          content: "const k = 'sk-proj-abcdefghijklmnopqrstuvwxyz123456';",
        };
      }
      return null;
    });

    ensureCollection.mockResolvedValue("repo-99");
    embedChunks.mockResolvedValue([new Float32Array(768).fill(0.5)]);

    const res = await runFullIngest({
      userId: "u1",
      repoId: 99,
      repoName: "app",
      repoFullName: "o/app",
      repoOwner: "o",
      defaultBranch: "main",
    });

    expect(res.indexedFiles).toBe(1);
    expect(res.chunks).toBe(1);
    expect(upsertChunks).toHaveBeenCalledTimes(1);
    expect(repoChunkBulkWrite).toHaveBeenCalledTimes(1);
    expect(activeRepoUpdateOne).toHaveBeenLastCalledWith(
      { _id: "ar1" },
      expect.objectContaining({
        $set: expect.objectContaining({
          ingestStatus: "ready",
          ingestSha: "tree-sha",
          qdrantCollection: "repo-99",
        }),
      }),
    );
  });

  it("triggers full re-ingest when >40% of indexed files changed", async () => {
    repoChunkDistinct.mockResolvedValue(["a.js", "b.js"]);

    const res = await runIncrementalIngest({
      userId: "u1",
      repoId: 99,
      repoName: "app",
      repoFullName: "o/app",
      repoOwner: "o",
      defaultBranch: "main",
      accessToken: "tok",
      commitFiles: [
        { filename: "a.js", status: "modified" },
        { filename: "b.js", status: "modified" },
      ],
      commitSha: "c1",
    });

    expect(res).toEqual({ mode: "full-queued", changed: 2 });
    expect(enqueueFullIngest).toHaveBeenCalledWith(
      expect.objectContaining({ repoId: 99, reason: "drift" }),
    );
  });

  it("incrementally deletes removed files and re-indexes modified files when drift <=40%", async () => {
    repoChunkDistinct.mockResolvedValue([
      "a.js",
      "b.js",
      "c.js",
      "d.js",
      "e.js",
    ]);
    getFileContent.mockResolvedValue({
      path: "a.js",
      sha: "sha-new",
      content: "export const updated = true;",
    });
    embedChunks.mockResolvedValue([new Float32Array(768).fill(0.2)]);

    const res = await runIncrementalIngest({
      userId: "u1",
      repoId: 99,
      repoName: "app",
      repoFullName: "o/app",
      repoOwner: "o",
      defaultBranch: "main",
      accessToken: "tok",
      commitFiles: [
        { filename: "a.js", status: "modified" },
        { filename: "b.js", status: "removed" },
      ],
      commitSha: "c2",
    });

    expect(res).toEqual({ mode: "incremental", updatedFiles: 1, chunks: 1 });
    expect(deleteByFile).toHaveBeenCalledWith("99", ["b.js", "a.js"]);
    expect(upsertChunks).toHaveBeenCalledTimes(1);
    expect(invalidateBm25Cache).toHaveBeenCalledWith("99");
  });
});
