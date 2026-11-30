import { Schema, model } from "mongoose";

const repoChunkSchema = new Schema(
  {
    chunkId: { type: String, required: true, unique: true, index: true },
    repoId: { type: String, required: true, index: true },
    filePath: { type: String, required: true },
    content: { type: String, required: true },
    startLine: { type: Number, required: true },
    endLine: { type: Number, required: true },
    chunkType: {
      type: String,
      enum: ["function", "class", "module", "block"],
      default: "module",
    },
    symbols: { type: [String], default: [] },
    language: { type: String, default: "" },
    sha: { type: String, default: "" },
    tokens: { type: Number, default: 0 },
  },
  { timestamps: true },
);

repoChunkSchema.index({ repoId: 1, filePath: 1 });

const RepoChunk = model("RepoChunk", repoChunkSchema);

export default RepoChunk;
