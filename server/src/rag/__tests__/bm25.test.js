import { describe, it, expect } from "vitest";
import { BM25Index, tokenizeCode } from "../bm25.js";

describe("bm25", () => {
  it("tokenizes camelCase, snake_case, and paths into searchable terms", () => {
    const tokens = tokenizeCode(
      "src/rag/budgetGovernor.js createBudget_governor",
    );
    expect(tokens).toEqual(
      expect.arrayContaining([
        "budgetgovernor",
        "budget",
        "governor",
        "create",
      ]),
    );
  });

  it("ranks exact identifier matches above unrelated chunks and supports JSON round-trip", () => {
    const docs = [
      {
        chunkId: "1:src/auth.js:0",
        filePath: "src/auth.js",
        symbols: ["verifyJwtToken"],
        content:
          "export function verifyJwtToken(token) { return jwt.verify(token); }",
      },
      {
        chunkId: "1:src/email.js:0",
        filePath: "src/email.js",
        symbols: ["sendWelcomeEmail"],
        content:
          "export function sendWelcomeEmail(to) { return resend.send({ to }); }",
      },
    ];

    const idx = new BM25Index(docs);
    const restored = BM25Index.fromJSON(idx.toJSON());

    const results = restored.search("verifyJwtToken", 5);
    expect(results).toHaveLength(1);
    expect(results[0].chunkId).toBe("1:src/auth.js:0");
  });
});
