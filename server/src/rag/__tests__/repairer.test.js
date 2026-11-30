import { describe, it, expect, vi } from "vitest";
import { verifyAndRepair } from "../repairer.js";

const GATE_CTX = {
  repoTreePaths: ["src/index.js", "package.json"],
  repoStructure: "├── src/\n└── package.json",
  factSheet: {
    entryPoints: [
      { command: "npm run dev", scriptKey: "dev", evidence: "package.json:4" },
    ],
    envVars: [
      {
        name: "PORT",
        defaultValue: "3000",
        description: "Port",
        evidence: "src/index.js:1",
      },
    ],
    features: [],
  },
  ragContext: {
    manifestFiles: {
      "package.json": JSON.stringify({ scripts: { dev: "node src/index.js" } }),
    },
    retrievedChunks: [
      { filePath: "src/index.js", content: "process.env.PORT" },
    ],
    changedFiles: [],
  },
};

describe("repairer", () => {
  it("makes zero calls when gates already pass", async () => {
    const openai = { chat: vi.fn() };
    const res = await verifyAndRepair({
      readme: "# App\n\nRun `npm run dev` on `src/index.js`.",
      gateContext: GATE_CTX,
      openai,
    });
    expect(res.repaired).toBe(false);
    expect(openai.chat).not.toHaveBeenCalled();
  });

  it("runs at most 1 repair call and strips any items that still fail afterwards", async () => {
    const openai = {
      chat: vi.fn().mockResolvedValue({
        text: JSON.stringify({
          fixes: [
            { target: "npm run bogus", replacement: "npm run dev" },
            // leaves `src/missing.js` unfixed to test deterministic fallback deletion
          ],
        }),
        usage: { inputTokens: 200, cachedInputTokens: 0, outputTokens: 30 },
        costUsd: 0.00003,
      }),
    };

    const broken = [
      "# App",
      "",
      "Run `npm run bogus`.",
      "Also inspect `src/missing.js` for details.",
      "Main entry is `src/index.js`.",
    ].join("\n");

    const res = await verifyAndRepair({
      readme: broken,
      gateContext: GATE_CTX,
      runId: "r1",
      repoId: "1",
      openai,
    });

    expect(openai.chat).toHaveBeenCalledTimes(1);
    expect(res.repaired).toBe(true);
    expect(res.readme).toContain("npm run dev");
    expect(res.readme).not.toContain("src/missing.js");
    expect(res.readme).toContain("src/index.js");
  });

  it("throws without committing when structural gates fail (missing H1)", async () => {
    await expect(
      verifyAndRepair({
        readme: "No H1 heading here",
        gateContext: GATE_CTX,
        openai: { chat: vi.fn() },
      }),
    ).rejects.toThrow(/Structural README gate failed/);
  });
});
