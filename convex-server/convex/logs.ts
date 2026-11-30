import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import {
  deliveryModeValidator,
  ingestStatusValidator,
  pipelineStageValidator,
} from "./schema";

export const DEFAULT_INGEST_STATUS = "pending" as const;
export const DEFAULT_DELIVERY_MODE = "pull-request" as const;

export const addLogMessage = mutation({
  args: {
    logId: v.string(),
    message: v.string(),
    stage: v.optional(pipelineStageValidator),
    ingestStatus: v.optional(ingestStatusValidator),
    deliveryMode: v.optional(deliveryModeValidator),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("logMessages", {
      logId: args.logId,
      message: args.message,
      createdAt: Date.now(),
      ...(args.stage !== undefined ? { stage: args.stage } : {}),
      ...(args.ingestStatus !== undefined
        ? { ingestStatus: args.ingestStatus }
        : {}),
      ...(args.deliveryMode !== undefined
        ? { deliveryMode: args.deliveryMode }
        : {}),
    });
  },
});

export const getLogMessages = query({
  args: { logId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("logMessages")
      .withIndex("by_logId", (q) => q.eq("logId", args.logId))
      .order("asc")
      .take(200);
  },
});

/**
 * Additive summary query for RAG v2 log streams; falls back to safe v2
 * defaults (`pending` / `pull-request`) for legacy rows without optional fields.
 */
export const getLogSummary = query({
  args: { logId: v.string() },
  handler: async (ctx, args) => {
    const messages = await ctx.db
      .query("logMessages")
      .withIndex("by_logId", (q) => q.eq("logId", args.logId))
      .order("asc")
      .take(200);

    const latest = messages[messages.length - 1] ?? null;
    return {
      count: messages.length,
      latestMessage: latest?.message ?? null,
      stage: latest?.stage ?? null,
      ingestStatus: latest?.ingestStatus ?? DEFAULT_INGEST_STATUS,
      deliveryMode: latest?.deliveryMode ?? DEFAULT_DELIVERY_MODE,
      updatedAt: latest?.createdAt ?? null,
    };
  },
});
