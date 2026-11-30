import { describe, it, expect, vi } from "vitest";
import {
  extractImports,
  getOneHopNeighbors,
  buildDefsForFile,
} from "../symbol.graph.js";

describe("symbol.graph", () => {
  it("extracts and resolves relative JS/TS imports while ignoring npm packages", () => {
    const repoFiles = new Set([
      "src/index.js",
      "src/services/auth.js",
      "src/utils/index.js",
    ]);

    const edges = extractImports(
      [
        `import express from "express";`,
        `import { login } from "./services/auth";`,
        `const utils = require("./utils");`,
      ].join("\n"),
      "src/index.js",
      "javascript",
      repoFiles,
    );

    expect(edges).toEqual([
      {
        fromFile: "src/index.js",
        toFile: "src/services/auth.js",
        symbols: [],
        kind: "import",
      },
      {
        fromFile: "src/index.js",
        toFile: "src/utils/index.js",
        symbols: [],
        kind: "require",
      },
    ]);
  });

  it("extracts Python imports against repo file set", () => {
    const repoFiles = new Set(["app/main.py", "app/db.py"]);
    const edges = extractImports(
      "from .db import get_conn, close_conn\nimport os\n",
      "app/main.py",
      "python",
      repoFiles,
    );

    expect(edges).toEqual([
      {
        fromFile: "app/main.py",
        toFile: "app/db.py",
        symbols: ["get_conn", "close_conn"],
        kind: "import",
      },
    ]);
  });

  it("resolves 1-hop consumers and dependencies from SymbolEdge model", async () => {
    const EdgeModel = {
      distinct: vi
        .fn()
        .mockResolvedValueOnce(["src/routes.js", "src/service.js"])
        .mockResolvedValueOnce(["src/db.js"]),
    };

    const res = await getOneHopNeighbors("1", ["src/service.js"], {
      EdgeModel,
    });
    expect(res.consumers).toEqual(["src/routes.js"]);
    expect(res.dependencies).toEqual(["src/db.js"]);
    expect(res.allNeighbors).toEqual(["src/routes.js", "src/db.js"]);
  });

  it("builds export defs for a file", () => {
    const def = buildDefsForFile({
      filePath: "src\\service.js",
      language: "javascript",
      content: "export class AuthService {}",
    });
    expect(def.filePath).toBe("src/service.js");
    expect(def.exports[0].name).toBe("AuthService");
  });
});
