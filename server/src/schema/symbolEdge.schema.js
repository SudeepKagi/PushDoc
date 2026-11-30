import { Schema, model } from "mongoose";

const symbolEdgeSchema = new Schema(
  {
    repoId: { type: String, required: true, index: true },
    fromFile: { type: String, required: true },
    toFile: { type: String, required: true },
    symbols: { type: [String], default: [] },
    kind: {
      type: String,
      enum: ["import", "require", "dynamic-import"],
      default: "import",
    },
  },
  { timestamps: true },
);

symbolEdgeSchema.index({ repoId: 1, fromFile: 1 });
symbolEdgeSchema.index({ repoId: 1, toFile: 1 });

const SymbolEdge = model("SymbolEdge", symbolEdgeSchema);

export default SymbolEdge;
