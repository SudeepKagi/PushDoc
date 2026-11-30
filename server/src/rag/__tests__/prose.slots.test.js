import { describe, it, expect, vi } from "vitest";
import { fillProseSlots } from "../prose.slots.js";

describe("prose.slots", () => {
  it("calls gpt-6-luna with strict schema and 1500 max output tokens", async () => {
    const openai = {
      chat: vi.fn().mockResolvedValue({
        text: JSON.stringify({
          tagline: "Fast API service.",
          overview: "Handles webhooks reliably.",
          features: [{ index: 0, text: "Validates incoming requests" }],
          howItWorks: "Requests flow from router to worker.",
        }),
        usage: { inputTokens: 400, cachedInputTokens: 200, outputTokens: 80 },
        costUsd: 0.00006,
      }),
    };

    const { prose } = await fillProseSlots({
      factSheet: {
        projectType: "api",
        stack: [],
        entryPoints: [],
        features: [
          { description: "Validates requests", evidence: "src/app.js:10" },
        ],
        mermaidNodes: [],
        mermaidEdges: [],
      },
      slots: ["tagline", "overview", "features", "howItWorks"],
      repoId: "1",
      repoOwner: "o",
      repoName: "api",
      runId: "r1",
      effort: "medium",
      openai,
    });

    expect(openai.chat).toHaveBeenCalledWith(
      expect.objectContaining({
        maxOutputTokens: 1500,
        effort: "medium",
        callerLabel: "prose-slots",
      }),
    );
    expect(prose.tagline).toBe("Fast API service.");
    expect(prose.features).toHaveLength(1);
  });
});
