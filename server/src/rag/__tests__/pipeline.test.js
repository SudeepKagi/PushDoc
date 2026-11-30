import { describe, it, expect, vi } from "vitest";

vi.mock("../../services/convex.service.js", () => ({
  liveUpdate: vi.fn(),
}));

const { runRagPipeline, selectRagMode } = await import("../pipeline.js");

describe("selectRagMode", () => {
  it("picks full when README is missing/stub and patch when structured", () => {
    expect(selectRagMode("").mode).toBe("full");
    expect(selectRagMode("# App\nTODO: fill this").mode).toBe("full");
    expect(
      selectRagMode(
        [
          "# App",
          "",
          "Detailed production service documentation covering webhook intake, queueing, and automated formatting.",
          "",
          "## Installation",
          "Run `npm install` to install dependencies.",
          "",
          "## Usage",
          "Run `npm start` to start the Express server.",
          "",
          "## Configuration",
          "Set the `PORT` environment variable before starting the API server locally or in CI.",
        ].join("\n"),
      ).mode,
    ).toBe("patch");
  });
});

describe("runRagPipeline", () => {
  it("executes full mode in 2 LLM calls (fact-sheet + prose-slots) when gates pass", async () => {
    const openai = {
      chat: vi
        .fn()
        .mockResolvedValueOnce({
          text: JSON.stringify({
            projectType: "api",
            stack: [
              { name: "Express", role: "Backend", evidence: "src/index.js:1" },
              { name: "Redis", role: "Cache", evidence: "src/redis.js:1" },
            ],
            entryPoints: [
              {
                command: "npm run dev",
                scriptKey: "dev",
                evidence: "package.json:5",
              },
            ],
            envVars: [
              {
                name: "PORT",
                defaultValue: "3000",
                description: "Port",
                evidence: "src/index.js:4",
              },
            ],
            apiRoutes: [
              {
                method: "GET",
                path: "/health",
                description: "Health",
                evidence: "src/index.js:6",
              },
            ],
            features: [
              {
                description: "Exposes health endpoint",
                evidence: "src/index.js:6",
              },
            ],
            mermaidNodes: [],
            mermaidEdges: [],
            hasLicense: false,
            licenseType: null,
            hasTests: false,
            testRunner: null,
            hasCI: false,
            ciWorkflowFile: null,
          }),
          usage: {
            inputTokens: 800,
            cachedInputTokens: 400,
            outputTokens: 200,
          },
          costUsd: 0.00014,
        })
        .mockResolvedValueOnce({
          text: JSON.stringify({
            tagline: "Express API backed by Redis.",
            overview: "Provides a fast HTTP service with Redis caching.",
            features: [{ index: 0, text: "Exposes health status endpoint" }],
            howItWorks: "",
          }),
          usage: { inputTokens: 400, cachedInputTokens: 200, outputTokens: 80 },
          costUsd: 0.00006,
        }),
    };

    const res = await runRagPipeline({
      mode: "full",
      runId: "r1",
      repoTreePaths: ["src/index.js", "src/redis.js", "package.json"],
      ragContext: {
        repoId: "1",
        repoOwner: "o",
        repoName: "api",
        repoStructure: "├── src/\n└── package.json",
        manifestFiles: {
          "package.json": JSON.stringify({
            scripts: { dev: "node src/index.js" },
          }),
        },
        retrievedChunks: [
          { filePath: "src/index.js", content: "process.env.PORT" },
        ],
        changedFiles: [],
        symbolEdges: [],
      },
      openai,
    });

    expect(res.skipped).toBe(false);
    expect(res.callsMade).toBe(2);
    expect(res.repaired).toBe(false);
    expect(res.readme).toContain("# api");
    expect(res.readme).toContain("Exposes health status endpoint");
    expect(res.readme).not.toContain("src/index.js:6");
    expect(res.evidenceSidecar?.features?.[0]?.evidence).toBe("src/index.js:6");
    expect(res.readme).toContain("npm run dev");
  });

  it("executes patch mode in 1 LLM call when gates pass", async () => {
    const existing = [
      "# api",
      "Old tagline",
      "",
      "## Usage",
      "Run `npm run dev`.",
      "",
      "## License",
      "MIT",
    ].join("\n");

    const openai = {
      chat: vi.fn().mockResolvedValueOnce({
        text: JSON.stringify({
          updates: [
            {
              section: "Usage",
              content: "## Usage\nRun `npm run dev` using `src/index.js`.",
            },
          ],
        }),
        usage: { inputTokens: 400, cachedInputTokens: 200, outputTokens: 50 },
        costUsd: 0.00005,
      }),
    };

    const res = await runRagPipeline({
      mode: "patch",
      runId: "r2",
      existingReadme: existing,
      repoTreePaths: ["src/index.js", "package.json"],
      ragContext: {
        repoId: "1",
        repoOwner: "o",
        repoName: "api",
        repoStructure: "├── src/\n└── package.json",
        manifestFiles: {
          "package.json": JSON.stringify({
            scripts: { dev: "node src/index.js" },
          }),
        },
        retrievedChunks: [],
        changedFiles: [],
      },
      openai,
    });

    expect(res.skipped).toBe(false);
    expect(res.callsMade).toBe(1);
    expect(res.readme).toContain("Run `npm run dev` using `src/index.js`.");
  });
});
