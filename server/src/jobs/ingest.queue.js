import { Queue } from "bullmq";
import { ingestConnection as connection } from "../utils/redis.js";

export const ingestQueue = new Queue("ingest-jobs", {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 10_000 },
    removeOnComplete: { count: 50 },
    removeOnFail: { count: 25 },
  },
});

export async function enqueueFullIngest({
  userId,
  repoId,
  repoName,
  repoFullName,
  repoOwner,
  defaultBranch,
  reason = "initial",
}) {
  const jobId = `ingest:${repoId}:${reason}:${Math.floor(Date.now() / 10_000)}`;
  return ingestQueue.add(
    "full-ingest",
    {
      userId,
      repoId,
      repoName,
      repoFullName,
      repoOwner,
      defaultBranch,
      ingestType: "full",
      reason,
    },
    { jobId },
  );
}
