import { describe, it, expect } from "vitest";
import {
  shouldSkipFile,
  redactSecrets,
  containsSecrets,
} from "../secret.scanner.js";

describe("shouldSkipFile", () => {
  it("skips .env files, private keys, lockfiles, minified assets, and binaries", () => {
    expect(shouldSkipFile(".env")).toBe(true);
    expect(shouldSkipFile("server/.env.production")).toBe(true);
    expect(shouldSkipFile("keys/pushdoc.private-key.pem")).toBe(true);
    expect(shouldSkipFile(".ssh/id_rsa")).toBe(true);
    expect(shouldSkipFile("pnpm-lock.yaml")).toBe(true);
    expect(shouldSkipFile("dist/app.min.js")).toBe(true);
    expect(shouldSkipFile("assets/logo.png")).toBe(true);
  });

  it("allows .env.example and regular source files", () => {
    expect(shouldSkipFile("server/.env.example")).toBe(false);
    expect(shouldSkipFile("server/src/index.js")).toBe(false);
    expect(shouldSkipFile("package.json")).toBe(false);
  });
});

describe("redactSecrets", () => {
  it("redacts vendor tokens, private keys, and connection credentials without leaking values", () => {
    const sample = [
      "OPENAI_API_KEY=sk-proj-abcdefghijklmnopqrstuvwxyz123456",
      "GITHUB_TOKEN=ghp_1234567890abcdefghijklmnopqrstuvwxyz",
      "AWS_KEY=AKIAIOSFODNN7EXAMPLE",
      "MONGO=mongodb+srv://admin:SuperSecretPass99@cluster0.mongodb.net/db",
      "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG\n-----END PRIVATE KEY-----",
    ].join("\n");

    const { redacted, hits, hasSecrets } = redactSecrets(sample, "test.js");
    expect(hasSecrets).toBe(true);
    expect(hits.length).toBeGreaterThanOrEqual(5);
    expect(redacted).not.toContain("SuperSecretPass99");
    expect(redacted).not.toContain("AKIAIOSFODNN7EXAMPLE");
    expect(redacted).not.toContain("MIIEvQIBADANBgkqhkiG");
    expect(redacted).toContain("[REDACTED:");
  });

  it("does not flag normal 40-char git commit SHAs or placeholder env examples", () => {
    const safeText = [
      "const sha = 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3';",
      "API_KEY='your-api-key-here'",
      "const secret = process.env.GITHUB_WEBHOOK_SECRET;",
    ].join("\n");

    const { hasSecrets, hits } = redactSecrets(safeText, "safe.js");
    expect(hasSecrets).toBe(false);
    expect(hits).toEqual([]);
    expect(containsSecrets(safeText)).toBe(false);
  });
});
