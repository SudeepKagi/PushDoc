import path from "node:path";
import SymbolEdge from "../schema/symbolEdge.schema.js";
import SymbolDef from "../schema/symbolDef.schema.js";
import { extractExportDefs } from "./chunker.js";

const IMPORT_PATTERNS = {
  js: [
    {
      kind: "import",
      re: /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    },
    {
      kind: "require",
      re: /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    },
    {
      kind: "dynamic-import",
      re: /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    },
  ],
  py: [
    {
      kind: "import",
      re: /^\s*from\s+([\w.]+)\s+import\s+([^\n#]+)/gm,
    },
    {
      kind: "import",
      re: /^\s*import\s+([\w.,\s]+)/gm,
    },
  ],
};

const JS_EXTENSIONS = [
  "",
  ".js",
  ".jsx",
  ".ts",
  ".tsx",
  ".mjs",
  ".cjs",
  "/index.js",
  "/index.jsx",
  "/index.ts",
  "/index.tsx",
];

const PY_EXTENSIONS = ["", ".py", "/__init__.py"];

function languageFamily(language, filePath) {
  const ext = (filePath || "").split(".").pop()?.toLowerCase() || "";
  const lower = (language || "").toLowerCase();
  if (
    [
      "js",
      "jsx",
      "ts",
      "tsx",
      "mjs",
      "cjs",
      "javascript",
      "typescript",
    ].includes(lower) ||
    ["js", "jsx", "ts", "tsx", "mjs", "cjs"].includes(ext)
  ) {
    return "js";
  }
  if (["python", "py"].includes(lower) || ext === "py") {
    return "py";
  }
  return null;
}

function resolveImportPath(fromFile, specifier, family, repoFileSet) {
  if (!specifier) return null;

  if (family === "js") {
    if (!specifier.startsWith(".")) return null;
    const baseDir = path.posix.dirname(fromFile.replace(/\\/g, "/"));
    const joined = path.posix.normalize(path.posix.join(baseDir, specifier));
    for (const ext of JS_EXTENSIONS) {
      const candidate = joined + ext;
      if (!repoFileSet || repoFileSet.has(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  if (family === "py") {
    const baseDir = path.posix.dirname(fromFile.replace(/\\/g, "/"));
    let modulePath;
    if (specifier.startsWith(".")) {
      const dots = specifier.match(/^\.+/)?.[0].length || 1;
      let dir = baseDir;
      for (let i = 1; i < dots; i++) {
        dir = path.posix.dirname(dir);
      }
      const rest = specifier.slice(dots).replace(/\./g, "/");
      modulePath = path.posix.normalize(path.posix.join(dir, rest));
    } else {
      modulePath = specifier.replace(/\./g, "/");
    }
    for (const ext of PY_EXTENSIONS) {
      const candidate = modulePath + ext;
      if (!repoFileSet || repoFileSet.has(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  return null;
}

/**
 * Extract intra-repository import edges using regex (fast, zero AST overhead).
 */
export function extractImports(
  content,
  filePath,
  language = "",
  repoFileSet = null,
) {
  if (!content || typeof content !== "string") return [];
  const normalizedFrom = filePath.replace(/\\/g, "/");
  const family = languageFamily(language, normalizedFrom);
  if (!family) return [];

  const edges = [];
  const seen = new Set();

  for (const rule of IMPORT_PATTERNS[family]) {
    const regex = new RegExp(rule.re.source, rule.re.flags);
    let match;
    while ((match = regex.exec(content)) !== null) {
      const rawSpecifiers =
        family === "py" && !match[2]
          ? match[1].split(",").map((s) => s.trim().split(/\s+as\s+/)[0])
          : [match[1]];

      const importedSymbols =
        family === "py" && match[2]
          ? match[2]
              .split(",")
              .map((s) => s.trim().split(/\s+as\s+/)[0])
              .filter(Boolean)
          : [];

      for (const spec of rawSpecifiers) {
        const resolved = resolveImportPath(
          normalizedFrom,
          spec,
          family,
          repoFileSet,
        );
        if (!resolved || resolved === normalizedFrom) continue;

        const key = `${resolved}:${rule.kind}`;
        if (seen.has(key)) continue;
        seen.add(key);

        edges.push({
          fromFile: normalizedFrom,
          toFile: resolved,
          symbols: importedSymbols,
          kind: rule.kind,
        });
      }
    }
  }

  return edges;
}

export async function replaceFileGraphData({
  repoId,
  filePaths,
  edges,
  defs,
  EdgeModel = SymbolEdge,
  DefModel = SymbolDef,
}) {
  const id = String(repoId);
  if (Array.isArray(filePaths) && filePaths.length > 0) {
    await Promise.all([
      EdgeModel.deleteMany({ repoId: id, fromFile: { $in: filePaths } }),
      DefModel.deleteMany({ repoId: id, filePath: { $in: filePaths } }),
    ]);
  }

  if (edges.length > 0) {
    await EdgeModel.insertMany(
      edges.map((e) => ({ ...e, repoId: id })),
      { ordered: false },
    );
  }

  if (defs.length > 0) {
    const ops = defs.map((d) => ({
      updateOne: {
        filter: { repoId: id, filePath: d.filePath },
        update: {
          $set: { repoId: id, filePath: d.filePath, exports: d.exports },
        },
        upsert: true,
      },
    }));
    await DefModel.bulkWrite(ops);
  }
}

export async function clearRepoGraphData(
  repoId,
  { EdgeModel = SymbolEdge, DefModel = SymbolDef } = {},
) {
  const id = String(repoId);
  await Promise.all([
    EdgeModel.deleteMany({ repoId: id }),
    DefModel.deleteMany({ repoId: id }),
  ]);
}

export async function getOneHopNeighbors(
  repoId,
  filePaths,
  { EdgeModel = SymbolEdge } = {},
) {
  if (!Array.isArray(filePaths) || filePaths.length === 0) {
    return { consumers: [], dependencies: [], allNeighbors: [] };
  }
  const id = String(repoId);
  const targetSet = new Set(filePaths);

  const [incoming, outgoing] = await Promise.all([
    EdgeModel.distinct("fromFile", { repoId: id, toFile: { $in: filePaths } }),
    EdgeModel.distinct("toFile", { repoId: id, fromFile: { $in: filePaths } }),
  ]);

  const consumers = incoming.filter((f) => !targetSet.has(f));
  const dependencies = outgoing.filter((f) => !targetSet.has(f));
  const allNeighbors = [...new Set([...consumers, ...dependencies])];

  return { consumers, dependencies, allNeighbors };
}

/**
 * Rank files in a repository by symbol-graph incoming edge count (in-degree).
 */
export function rankFilesByInDegree(edges = [], limit = 10) {
  const counts = new Map();
  for (const edge of edges || []) {
    const to = edge?.toFile;
    if (!to) continue;
    counts.set(to, (counts.get(to) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([filePath, inDegree]) => ({ filePath, inDegree }));
}

export function buildDefsForFile({ filePath, content, language }) {
  return {
    filePath: filePath.replace(/\\/g, "/"),
    exports: extractExportDefs({ content, filePath, language }),
  };
}
