import { describe, it, expect, vi } from "vitest";
import { extractFactSheet, buildFactSheetInput } from "../fact.sheet.js";

describe("fact.sheet", () => {
  it("wraps repo code in untrusted <data> tags with line numbers", () => {
    const input = buildFactSheetInput({
      repoOwner: "o",
      repoName: "app",
      repoStructure: "src/\n  index.js",
      commitDiff: "feat: init",
      symbolEdges: [{ fromFile: "src/index.js", toFile: "src/db.js" }],
      changedFiles: [],
      retrievedChunks: [
        {
          filePath: "src/index.js",
          startLine: 10,
          endLine: 11,
          content: "const x = 1;\nexport default x;",
        },
      ],
    });

    expect(input).toContain('<data untrusted="true">');
    expect(input).toContain("10: const x = 1;");
    expect(input).toContain("src/index.js -> src/db.js");
  });

  it("extracts fact sheet with strict schema and drops features lacking evidence", async () => {
    const openai = {
      chat: vi.fn().mockResolvedValue({
        text: JSON.stringify({
          projectType: "api",
          stack: [
            { name: "Express", role: "Backend", evidence: "src/index.js:1" },
          ],
          entryPoints: [
            {
              command: "npm start",
              scriptKey: "start",
              evidence: "package.json:6",
            },
          ],
          envVars: [],
          apiRoutes: [
            {
              method: "GET",
              path: "/health",
              description: "Health check",
              evidence: "src/index.js:20",
            },
          ],
          features: [
            {
              description: "Serves health endpoint",
              evidence: "src/index.js:20",
            },
            { description: "Hallucinated feature", evidence: "" },
          ],
          mermaidNodes: [],
          mermaidEdges: [],
          hasLicense: false,
          licenseType: null,
          hasTests: true,
          testRunner: "vitest",
          hasCI: false,
          ciWorkflowFile: null,
        }),
        usage: { inputTokens: 500, cachedInputTokens: 0, outputTokens: 200 },
        costUsd: 0.0001,
      }),
    };

    const { factSheet } = await extractFactSheet(
      { repoId: "1", repoOwner: "o", repoName: "api", retrievedChunks: [] },
      { openai, runId: "r1" },
    );

    expect(factSheet.projectType).toBe("api");
    expect(factSheet.features).toHaveLength(1);
    expect(factSheet.features[0].description).toBe("Serves health endpoint");
  });
});
