import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const ingestStatusValidator = v.union(
  v.literal("pending"),
  v.literal("ingesting"),
  v.literal("ready"),
  v.literal("failed"),
);

export const deliveryModeValidator = v.union(
  v.literal("pull-request"),
  v.literal("direct"),
);

export const pipelineStageValidator = v.union(
  v.literal("webhook"),
  v.literal("ingest"),
  v.literal("retrieve"),
  v.literal("synthesize"),
  v.literal("gates"),
  v.literal("deliver"),
  v.literal("cleanup"),
);

export default defineSchema({
  logMessages: defineTable({
    logId: v.string(),
    message: v.string(),
    createdAt: v.number(),
    // Additive RAG v2 run metadata (optional so legacy rows stay valid)
    stage: v.optional(pipelineStageValidator),
    ingestStatus: v.optional(ingestStatusValidator),
    deliveryMode: v.optional(deliveryModeValidator),
  }).index("by_logId", ["logId"]),

  // Additive repository index mirror table (optional; unused by legacy callers)
  repoStates: defineTable({
    repoId: v.number(),
    repoFullName: v.optional(v.string()),
    ingestStatus: ingestStatusValidator,
    lastIngestedAt: v.optional(v.number()),
    contextRichnessScore: v.optional(v.number()),
    deliveryMode: v.optional(deliveryModeValidator),
    updatedAt: v.number(),
  }).index("by_repoId", ["repoId"]),
});
