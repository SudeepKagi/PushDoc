import { describe, it, expect, vi } from "vitest";

vi.mock("../../services/convex.service.js", () => ({
  liveUpdate: vi.fn(),
}));

const { patchReadmeWithRag } = await import("../patcher.js");

const EXISTING_README = [
  "# Demo",
  "Intro text",
  "",
  "## Usage",
  "Run `npm start`.",
  "",
  "## License",
  "MIT",
].join("\n");

describe("patcher", () => {
  it("patches only editable sections using retrieved RAG context", async () => {
    const openai = {
      chat: vi.fn().mockResolvedValue({
        text: JSON.stringify({
          updates: [
            {
              section: "Usage",
              content: "## Usage\nRun `npm run dev` to start locally.",
            },
          ],
        }),
        usage: { inputTokens: 600, cachedInputTokens: 300, outputTokens: 60 },
        costUsd: 0.00006,
      }),
    };

    const res = await patchReadmeWithRag({
      ragContext: {
        repoId: "1",
        repoOwner: "o",
        repoName: "demo",
        commitDiff: "Modified package.json",
        changedFiles: [
          {
            path: "package.json",
            content: '{"scripts":{"dev":"node index.js"}}',
          },
        ],
        retrievedChunks: [
          {
            filePath: "src/index.js",
            startLine: 1,
            endLine: 5,
            content: "app.listen(3000)",
          },
        ],
      },
      existingReadme: EXISTING_README,
      runId: "r1",
      openai,
    });

    expect(res.skipped).toBe(false);
    expect(res.patchedSections).toEqual(["Usage"]);
    expect(res.readme).toContain("npm run dev");
    expect(res.readme).toContain("## License\nMIT");
  });

  it("skips when the model returns an empty updates array", async () => {
    const openai = {
      chat: vi.fn().mockResolvedValue({
        text: JSON.stringify({ updates: [] }),
        usage: { inputTokens: 300, cachedInputTokens: 0, outputTokens: 10 },
        costUsd: 0.00003,
      }),
    };

    const res = await patchReadmeWithRag({
      ragContext: {
        repoId: "1",
        repoOwner: "o",
        repoName: "demo",
        changedFiles: [],
        retrievedChunks: [],
      },
      existingReadme: EXISTING_README,
      runId: "r2",
      openai,
    });

    expect(res.skipped).toBe(true);
  });
});
