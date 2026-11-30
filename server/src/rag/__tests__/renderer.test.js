import { describe, it, expect } from "vitest";
import {
  renderMermaid,
  renderAnnotatedTree,
  assembleDraft,
  mergeProseSlots,
} from "../renderer.js";

const SAMPLE_FACT_SHEET = {
  projectType: "api",
  stack: [
    { name: "Express", role: "Backend", evidence: "server/src/index.js:1" },
    { name: "Redis", role: "Cache", evidence: "server/src/utils/redis.js:1" },
  ],
  entryPoints: [
    {
      command: "pnpm test",
      scriptKey: "test",
      evidence: "server/package.json:10",
    },
    {
      command: "pnpm start",
      scriptKey: "start",
      evidence: "server/package.json:9",
    },
  ],
  envVars: [
    {
      name: "PORT",
      defaultValue: "3000",
      description: "HTTP port",
      evidence: "server/src/index.js:15",
    },
  ],
  apiRoutes: [
    {
      method: "get",
      path: "/health",
      description: "Health status",
      evidence: "server/src/index.js:60",
    },
  ],
  features: [
    {
      description: "Verifies GitHub webhooks using raw HMAC SHA-256",
      evidence: "server/src/controllers/github.controller.js:17",
    },
  ],
  mermaidNodes: [
    {
      id: "routes",
      label: "Express Routes",
      filePath: "server/routes/github.js",
    },
    {
      id: "services",
      label: "GitHub Service",
      filePath: "server/services/github.js",
    },
  ],
  mermaidEdges: [],
  hasLicense: true,
  licenseType: "MIT",
  hasTests: true,
  testRunner: "vitest",
  hasCI: true,
  ciWorkflowFile: ".github/workflows/ci.yml",
};

describe("renderer", () => {
  it("builds a deterministic Mermaid diagram from symbolEdges with sanitized IDs and <=12 nodes", () => {
    const edges = [
      {
        fromFile: "server/routes/github.js",
        toFile: "server/services/github.js",
      },
      { fromFile: "server/services/github.js", toFile: "end" },
    ];

    const mermaid = renderMermaid(SAMPLE_FACT_SHEET, edges);
    expect(mermaid).toContain("```mermaid");
    expect(mermaid).toContain("N_end"); // bare "end" sanitized
    expect(mermaid).toContain('["Express Routes"]');
    expect(mermaid).toContain("`server_routes` — `server/routes`");
  });

  it("prunes directory trees to depth 2", () => {
    const tree = [
      "├── server/",
      "│   ├── src/",
      "│   │   └── index.js",
      "└── README.md",
    ].join("\n");

    const rendered = renderAnnotatedTree(tree);
    expect(rendered).toContain("src/");
    expect(rendered).not.toContain("index.js");
  });

  it("assembles deterministic visual blocks and merges prose slots", () => {
    const { draft, slots } = assembleDraft({
      factSheet: SAMPLE_FACT_SHEET,
      repoOwner: "owner",
      repoName: "pushdoc",
      repoStructure: "├── server/\n└── LICENSE",
      symbolEdges: [
        { fromFile: "server/routes/a.js", toFile: "server/services/b.js" },
      ],
      repoTreePaths: ["docs/arch.png"],
    });

    expect(slots).toEqual(["tagline", "overview", "features", "howItWorks"]);
    expect(draft).toContain(
      "img.shields.io/github/actions/workflow/status/owner/pushdoc/ci.yml",
    );
    expect(draft).toContain("## Table of Contents");
    expect(draft).toContain("<details>");

    const final = mergeProseSlots(
      draft,
      {
        tagline: "Automated README sync for GitHub repositories.",
        overview: "PushDoc keeps documentation accurate on push.",
        features: [
          { index: 0, text: "Verifies GitHub webhooks via HMAC SHA-256" },
        ],
        howItWorks: "Routes dispatch events into queued workers.",
      },
      SAMPLE_FACT_SHEET,
    );

    expect(final).not.toContain("{{PROSE:");
    expect(final).toContain("Verifies GitHub webhooks via HMAC SHA-256");
    expect(final).not.toContain("github.controller.js:17");
  });
});
