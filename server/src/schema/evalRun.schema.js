import { Schema, model } from "mongoose";

const evalRunSchema = new Schema(
  {
    runId: { type: String, required: true, unique: true, index: true },
    repoId: { type: String, required: true, index: true },
    repoName: { type: String, required: true },
    mode: { type: String, enum: ["rag", "legacy"], required: true },
    metrics: {
      invalidPaths: { type: Number, default: 0 },
      invalidCommands: { type: Number, default: 0 },
      ungroundedEnvVars: { type: Number, default: 0 },
      disallowedLinks: { type: Number, default: 0 },
      ungroundedFeatures: { type: Number, default: 0 },
      hallucinationRate: { type: Number, default: null },
      readmeTokens: { type: Number, default: 0 },
    },
    callsMade: { type: Number, default: 0 },
    costUsd: { type: Number, default: 0 },
    passedAllGates: { type: Boolean, default: false },
  },
  { timestamps: true },
);

const EvalRun = model("EvalRun", evalRunSchema);

export default EvalRun;
