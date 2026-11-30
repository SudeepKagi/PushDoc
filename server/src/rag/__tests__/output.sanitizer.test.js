import { describe, it, expect } from "vitest";
import {
  sanitizeOutput,
  assertNoSecretsInOutput,
} from "../output.sanitizer.js";

describe("output.sanitizer", () => {
  it("strips dangerous script/iframe tags, inline event handlers, and javascript URIs while keeping safe HTML", () => {
    const dirty = [
      `<div align="center">`,
      `<img src="https://img.shields.io/badge/a-b" onerror="alert(1)" />`,
      `<script>alert('xss')</script>`,
      `<iframe src="https://evil.com"></iframe>`,
      `[Click](javascript:alert(1))`,
      `</div>`,
    ].join("\n");

    const clean = sanitizeOutput(dirty);
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("<iframe");
    expect(clean).not.toContain("onerror");
    expect(clean).not.toContain("javascript:");
    expect(clean).toContain('<div align="center">');
    expect(clean).toContain("https://img.shields.io/badge/a-b");
  });

  it("throws UnrecoverableError when generated output contains a secret pattern", () => {
    expect(() =>
      assertNoSecretsInOutput(
        "Use token ghp_1234567890abcdefghijklmnopqrstuvwxyz",
      ),
    ).toThrow(/secret/i);
  });
});
