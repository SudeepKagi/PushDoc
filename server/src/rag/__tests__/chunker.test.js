import { describe, it, expect } from "vitest";
import {
  chunkFile,
  chunkIdToUuid,
  extractExportDefs,
  INGEST_CAPS,
} from "../chunker.js";

describe("chunkIdToUuid", () => {
  it("produces deterministic UUID strings accepted by Qdrant", () => {
    const a = chunkIdToUuid("123:src/index.js:0");
    const b = chunkIdToUuid("123:src/index.js:0");
    const c = chunkIdToUuid("123:src/index.js:1");

    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});

describe("chunkFile", () => {
  it("keeps small files (<100 lines) as a single module chunk", () => {
    const content = "export function hello() {\n  return 'world';\n}\n";
    const chunks = chunkFile({
      filePath: "src/hello.js",
      content,
      language: "javascript",
      sha: "sha1",
      repoId: 42,
    });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({
      chunkId: "42:src/hello.js:0",
      repoId: "42",
      filePath: "src/hello.js",
      chunkType: "module",
      startLine: 1,
      endLine: 4,
      symbols: ["hello"],
    });
  });

  it("splits medium JS files (100-500 lines) at function/class boundaries", () => {
    const pad = Array.from(
      { length: 55 },
      (_, i) => `const x${i} = ${i};`,
    ).join("\n");
    const content = [
      "// header",
      "export function alpha() {",
      pad,
      "}",
      "export class Beta {",
      pad,
      "}",
    ].join("\n");

    const chunks = chunkFile({
      filePath: "src/mod.js",
      content,
      language: "javascript",
      sha: "sha2",
      repoId: 1,
    });

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(
      chunks.some(
        (c) => c.chunkType === "function" && c.symbols.includes("alpha"),
      ),
    ).toBe(true);
    expect(
      chunks.some((c) => c.chunkType === "class" && c.symbols.includes("Beta")),
    ).toBe(true);
  });

  it("uses overlapping sliding windows for large files (>500 lines)", () => {
    const content = Array.from(
      { length: 620 },
      (_, i) => `const line_${i} = ${i};`,
    ).join("\n");
    const chunks = chunkFile({
      filePath: "src/big.js",
      content,
      language: "javascript",
      sha: "sha3",
      repoId: 7,
    });

    expect(chunks.length).toBeGreaterThanOrEqual(4);
    // Verify overlap between chunk 0 and chunk 1
    expect(chunks[1].startLine).toBeLessThan(chunks[0].endLine);
  });

  it("skips files exceeding the 100KB input cap", () => {
    const oversized = "a".repeat(INGEST_CAPS.maxFileBytes + 10);
    expect(
      chunkFile({
        filePath: "src/huge.js",
        content: oversized,
        repoId: 1,
      }),
    ).toEqual([]);
  });

  it("extracts exported symbol definitions", () => {
    const defs = extractExportDefs({
      filePath: "src/api.ts",
      language: "typescript",
      content:
        "export class Service {}\nexport async function run() {}\nexport const PORT = 3000;",
    });
    expect(defs.map((d) => d.name)).toEqual(["Service", "run", "PORT"]);
  });
});
