import { createHash } from "node:crypto";
import { estimateTokens } from "./openai.client.js";

export const INGEST_CAPS = {
  maxFiles: 300,
  maxFileBytes: 100 * 1024,
  maxChunksPerRepo: 3000,
  maxEmbedTokensPerRepo: 400_000,
};

const SMALL_FILE_MAX_LINES = 100;
const MEDIUM_FILE_MAX_LINES = 500;
const WINDOW_LINES = 200;
const WINDOW_OVERLAP = 50;
const MAX_DECLARATION_SPAN = 220;

const JS_TS_LANGUAGES = new Set([
  "javascript",
  "typescript",
  "jsx",
  "tsx",
  "js",
  "ts",
  "mjs",
  "cjs",
]);

const PY_LANGUAGES = new Set(["python", "py"]);

const JS_BOUNDARY_RE =
  /^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\s+(\w+)|class\s+(\w+))|^export\s+(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(?:\(|function)/;

const JS_EXPORT_RE =
  /^\s*export\s+(?:default\s+)?(?:async\s+)?(?:(class)\s+(\w+)|(function)\s+(\w+)|(const|let|var)\s+(\w+)|(default)\b)/;

const PY_BOUNDARY_RE = /^(?:(async\s+def|def)\s+(\w+)|class\s+(\w+))/;

/**
 * Deterministically convert a chunkId string into a UUID-formatted hex string
 * so Qdrant accepts it as a valid point ID across repeated upserts.
 */
export function chunkIdToUuid(chunkId) {
  const hex = createHash("sha256").update(String(chunkId)).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function detectLanguageFamily(language, filePath) {
  const lower = (language || "").toLowerCase();
  if (JS_TS_LANGUAGES.has(lower)) return "js";
  if (PY_LANGUAGES.has(lower)) return "py";
  const ext = (filePath || "").split(".").pop()?.toLowerCase() || "";
  if (["js", "jsx", "ts", "tsx", "mjs", "cjs"].includes(ext)) return "js";
  if (ext === "py") return "py";
  return "generic";
}

function findBoundaries(lines, family) {
  const boundaries = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (family === "js") {
      const m = line.match(JS_BOUNDARY_RE);
      if (m) {
        const name = m[1] || m[2] || m[3] || null;
        const kind = line.includes("class ") ? "class" : "function";
        boundaries.push({ lineIdx: i, kind, name });
      }
    } else if (family === "py") {
      const m = line.match(PY_BOUNDARY_RE);
      if (m) {
        const name = m[2] || m[3] || null;
        const kind = line.startsWith("class ") ? "class" : "function";
        boundaries.push({ lineIdx: i, kind, name });
      }
    }
  }
  return boundaries;
}

export function extractSymbolsFromLines(lines, family) {
  const found = new Set();
  for (const line of lines) {
    if (family === "js") {
      const exp = line.match(JS_EXPORT_RE);
      if (exp) {
        const name = exp[2] || exp[4] || exp[6] || (exp[7] ? "default" : null);
        if (name) found.add(name);
      }
      const b = line.match(JS_BOUNDARY_RE);
      if (b) {
        const name = b[1] || b[2] || b[3];
        if (name) found.add(name);
      }
    } else if (family === "py") {
      const py = line.match(PY_BOUNDARY_RE);
      if (py) {
        const name = py[2] || py[3];
        if (name && !name.startsWith("_")) found.add(name);
      }
    }
  }
  return [...found];
}

export function extractExportDefs({ content, filePath, language }) {
  if (!content) return [];
  const lines = content.split("\n");
  const family = detectLanguageFamily(language, filePath);
  const defs = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (family === "js") {
      const m = line.match(JS_EXPORT_RE);
      if (m) {
        const name = m[2] || m[4] || m[6] || "default";
        const kind = m[1]
          ? "class"
          : m[3]
            ? "function"
            : m[5]
              ? "const"
              : "default";
        defs.push({
          name,
          kind,
          startLine: i + 1,
          endLine: Math.min(lines.length, i + 20),
        });
      }
    } else if (family === "py") {
      const m = line.match(PY_BOUNDARY_RE);
      if (m) {
        const name = m[2] || m[3];
        if (name && !name.startsWith("_")) {
          defs.push({
            name,
            kind: line.startsWith("class ") ? "class" : "def",
            startLine: i + 1,
            endLine: Math.min(lines.length, i + 20),
          });
        }
      }
    }
  }

  return defs;
}

function makeChunk({
  repoId,
  filePath,
  index,
  lines,
  startIdx,
  endIdx,
  chunkType,
  language,
  sha,
  family,
}) {
  const slice = lines.slice(startIdx, endIdx);
  const text = slice.join("\n");
  return {
    chunkId: `${String(repoId)}:${filePath}:${index}`,
    repoId: String(repoId),
    filePath,
    content: text,
    startLine: startIdx + 1,
    endLine: endIdx,
    chunkType,
    symbols: extractSymbolsFromLines(slice, family),
    language: language || "",
    sha: sha || "",
    tokens: estimateTokens(text),
  };
}

function slidingWindowSpans(startIdx, endIdx, boundaries = []) {
  const spans = [];
  let cursor = startIdx;

  while (cursor < endIdx) {
    let targetEnd = Math.min(endIdx, cursor + WINDOW_LINES);
    if (targetEnd < endIdx && boundaries.length > 0) {
      // Snap end close to an upcoming or slightly earlier declaration boundary
      const nearby = boundaries.find(
        (b) => b.lineIdx > cursor + 80 && Math.abs(b.lineIdx - targetEnd) <= 25,
      );
      if (nearby) {
        targetEnd = nearby.lineIdx;
      }
    }
    spans.push({ startIdx: cursor, endIdx: targetEnd, chunkType: "block" });
    if (targetEnd >= endIdx) break;
    cursor = Math.max(cursor + 1, targetEnd - WINDOW_OVERLAP);
  }

  return spans;
}

/**
 * Semantically chunk a file into retrieval units with line numbers & symbol hints.
 * Enforces the 100 KB per-file cap.
 */
export function chunkFile({
  filePath,
  content,
  language = "",
  sha = "",
  repoId,
}) {
  if (!content || typeof content !== "string") return [];
  if (Buffer.byteLength(content, "utf8") > INGEST_CAPS.maxFileBytes) {
    return [];
  }

  const lines = content.split("\n");
  const totalLines = lines.length;
  const family = detectLanguageFamily(language, filePath);

  if (totalLines < SMALL_FILE_MAX_LINES) {
    return [
      makeChunk({
        repoId,
        filePath,
        index: 0,
        lines,
        startIdx: 0,
        endIdx: totalLines,
        chunkType: "module",
        language,
        sha,
        family,
      }),
    ];
  }

  const boundaries = findBoundaries(lines, family);
  const spans = [];

  if (totalLines <= MEDIUM_FILE_MAX_LINES && boundaries.length > 0) {
    if (boundaries[0].lineIdx > 0) {
      spans.push({
        startIdx: 0,
        endIdx: boundaries[0].lineIdx,
        chunkType: "module",
      });
    }

    for (let i = 0; i < boundaries.length; i++) {
      const startIdx = boundaries[i].lineIdx;
      const endIdx =
        i + 1 < boundaries.length ? boundaries[i + 1].lineIdx : totalLines;

      if (endIdx - startIdx > MAX_DECLARATION_SPAN) {
        spans.push(...slidingWindowSpans(startIdx, endIdx));
      } else {
        spans.push({
          startIdx,
          endIdx,
          chunkType: boundaries[i].kind,
        });
      }
    }
  } else {
    spans.push(...slidingWindowSpans(0, totalLines, boundaries));
  }

  return spans
    .filter((span) => span.endIdx > span.startIdx)
    .map((span, index) =>
      makeChunk({
        repoId,
        filePath,
        index,
        lines,
        startIdx: span.startIdx,
        endIdx: span.endIdx,
        chunkType: span.chunkType,
        language,
        sha,
        family,
      }),
    );
}
