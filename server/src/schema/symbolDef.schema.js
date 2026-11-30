import { Schema, model } from "mongoose";

const exportedSymbolSchema = new Schema(
  {
    name: { type: String, required: true },
    kind: {
      type: String,
      enum: ["class", "function", "const", "default", "def"],
      default: "function",
    },
    startLine: { type: Number, required: true },
    endLine: { type: Number, required: true },
  },
  { _id: false },
);

const symbolDefSchema = new Schema(
  {
    repoId: { type: String, required: true, index: true },
    filePath: { type: String, required: true },
    exports: { type: [exportedSymbolSchema], default: [] },
  },
  { timestamps: true },
);

symbolDefSchema.index({ repoId: 1, filePath: 1 }, { unique: true });

const SymbolDef = model("SymbolDef", symbolDefSchema);

export default SymbolDef;
