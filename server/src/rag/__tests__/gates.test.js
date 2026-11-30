import { describe, it, expect } from "vitest";
import {
  runVerificationGates,
  runQualityChecks,
  runRubricChecks,
} from "../gates.js";

const VALID_README = [
  "# Demo Repo",
  "",
  "## Features",
  "",
  "- Handles webhooks",
  "",
  "## Usage",
  "",
  "Run `npm run dev` or inspect `src/index.js`.",
  "",
  "## Configuration",
  "",
  "| Variable | Default | Description |",
  "| --- | --- | --- |",
  "| `PORT` | `3000` | Listen port |",
  "",
  "See [GitHub](https://github.com/o/demo).",
].join("\n");

const GATE_CTX = {
  repoTreePaths: ["src/index.js", "package.json"],
  repoStructure: "├── src/\n└── package.json",
  evidenceSidecar: {
    features: [
      { description: "Handles webhooks", evidence: "src/index.js:12" },
    ],
  },
  ragContext: {
    manifestFiles: {
      "package.json": JSON.stringify({ scripts: { dev: "node src/index.js" } }),
    },
    retrievedChunks: [
      {
        filePath: "src/index.js",
        content: "const port = process.env.PORT || 3000;",
      },
    ],
    changedFiles: [],
  },
};

describe("verification gates", () => {
  it("passes a fully grounded README with zero inline line citations using evidenceSidecar", () => {
    const report = runVerificationGates(VALID_README, GATE_CTX);
    expect(report.passed).toBe(true);
    expect(report.totalIssues).toBe(0);
  });

  it("flags hallucinated paths, unknown npm scripts, ungrounded env vars, disallowed links, uncited features, and inline line refs", () => {
    const badReadme = [
      "# Demo Repo",
      "",
      "## Features",
      "",
      "- Handles webhooks",
      "- Does magic without sidecar citation",
      "",
      "Check `src/nonexistent/phantom.js`, `src/index.js:12`, and run `npm run fake-script`.",
      "",
      "## Configuration",
      "",
      "| Variable | Default | Description |",
      "| --- | --- | --- |",
      "| `FAKE_SECRET_KEY` | — | Invented var |",
      "",
      "Visit [Phish](https://untrusted-random-domain.example/docs).",
    ].join("\n");

    const report = runVerificationGates(badReadme, GATE_CTX);
    expect(report.passed).toBe(false);
    const failedGateNames = report.failedGates.map((g) => g.gate);
    expect(failedGateNames).toEqual(
      expect.arrayContaining([
        "paths",
        "commands",
        "envVars",
        "links",
        "features",
        "inlineLineRefs",
      ]),
    );
  });

  it("validates template-agnostic rubric with synonym headings and non-empty sections", () => {
    const synonymReadme = [
      "# My Library",
      "",
      "## About",
      "",
      "Lightweight utility library for stream parsing.",
      "",
      "## Getting Started",
      "",
      "```bash",
      "npm install my-lib",
      "```",
      "",
      "## Quick Start",
      "",
      "```js",
      "import { parse } from 'my-lib';",
      "```",
    ].join("\n");

    const passRubric = runRubricChecks(synonymReadme);
    expect(passRubric.passed).toBe(true);
    expect(passRubric.checks).toEqual({
      hasDescription: true,
      hasInstall: true,
      hasUsage: true,
      noEmptySections: true,
    });

    const brokenRubric = runRubricChecks(
      [
        "# Tiny",
        "",
        "## Empty Section",
        "",
        "## Notes",
        "",
        "Just some misc notes.",
      ].join("\n"),
    );
    expect(brokenRubric.passed).toBe(false);
    expect(brokenRubric.checks.hasDescription).toBe(false);
    expect(brokenRubric.checks.hasInstall).toBe(false);
    expect(brokenRubric.checks.hasUsage).toBe(false);
    expect(brokenRubric.checks.noEmptySections).toBe(false);
  });

  it("validates quality checks (projectType required sections, non-empty sections, TOC anchors, badges, mermaid IDs, length)", () => {
    const goodReadme = [
      `![Last Commit](https://img.shields.io/github/last-commit/o/demo?style=flat-square)`,
      ``,
      `# Demo API`,
      ``,
      `## Table of Contents`,
      ``,
      `- [Overview](#overview)`,
      `- [Installation](#installation)`,
      `- [Features](#features)`,
      ``,
      `## Overview`,
      ``,
      `Provides REST endpoints for managing repositories safely.`,
      ``,
      `## Installation`,
      ``,
      "```bash\nnpm install\nnpm run dev\n```",
      ``,
      `## Features`,
      ``,
      `- Exposes status route (\`src/index.js:10\`)`,
      ``,
      '```mermaid\nflowchart LR\n  api_srv["API"] --> db_store["DB"]\n```',
    ].join("\n");

    const ok = runQualityChecks(goodReadme, { projectType: "api" });
    expect(ok.passed).toBe(true);

    const badReadme = [
      `![Fake](https://img.shields.io/npm/v/invented?style=flat-square)`,
      `# Tiny`,
      `## Table of Contents`,
      `- [Missing](#does-not-exist)`,
      `## Empty Section`,
      ``,
      `## Overview`,
      `Short.`,
      '```mermaid\nflowchart LR\n  end["Bad"]\n```',
    ].join("\n");

    const bad = runQualityChecks(badReadme, { projectType: "api" });
    expect(bad.passed).toBe(false);
    const messages = bad.issues.map((i) => i.message).join("\n");
    expect(messages).toContain("outside bounds");
    expect(messages).toContain("Empty section");
    expect(messages).toContain("Broken TOC/internal anchor");
    expect(messages).toContain("Disallowed or non-template badge URL");
    expect(messages).toContain('reserved keyword "end"');
    expect(messages).toContain("Missing required section");
  });
});
