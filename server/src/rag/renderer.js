import { findTechBadge, renderTechBadgeMarkdown } from "../utils/techBadges.js";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif"]);

const SECTION_ORDER_BY_TYPE = {
  "web-app": [
    "overview",
    "features",
    "techStack",
    "screenshots",
    "architecture",
    "installation",
    "configuration",
    "usage",
    "apiRoutes",
    "structure",
    "tests",
    "license",
  ],
  api: [
    "overview",
    "features",
    "techStack",
    "architecture",
    "installation",
    "configuration",
    "apiRoutes",
    "usage",
    "structure",
    "tests",
    "license",
  ],
  library: [
    "overview",
    "features",
    "techStack",
    "installation",
    "usage",
    "apiRoutes",
    "architecture",
    "configuration",
    "structure",
    "tests",
    "license",
  ],
  cli: [
    "overview",
    "features",
    "techStack",
    "installation",
    "usage",
    "configuration",
    "architecture",
    "structure",
    "tests",
    "license",
  ],
  ml: [
    "overview",
    "features",
    "techStack",
    "architecture",
    "installation",
    "configuration",
    "usage",
    "structure",
    "tests",
    "license",
  ],
  unknown: [
    "overview",
    "features",
    "techStack",
    "architecture",
    "installation",
    "configuration",
    "usage",
    "apiRoutes",
    "structure",
    "tests",
    "license",
  ],
};

function sanitizeNodeId(raw) {
  let clean = String(raw || "Node")
    .replace(/[^A-Za-z0-9]/g, "_")
    .replace(/^_+/, "");
  if (!clean || /^[0-9]/.test(clean) || clean.toLowerCase() === "end") {
    clean = `N_${clean || "mod"}`;
  }
  return clean.slice(0, 24);
}

function sanitizeLabel(label) {
  return String(label || "Module")
    .replace(/["`<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveBannerColors(stack = []) {
  const colors = [];
  for (const item of stack) {
    const badge = findTechBadge(item.name);
    if (badge && !colors.includes(badge.color)) {
      colors.push(badge.color);
      if (colors.length === 2) break;
    }
  }
  if (colors.length < 2) {
    return ["0f2027", "2c5364"];
  }
  return colors;
}

export function renderHeader(
  factSheet,
  { repoOwner, repoName, repoStructure },
) {
  const [hex1, hex2] = resolveBannerColors(factSheet.stack);
  const slug = repoOwner && repoName ? `${repoOwner}/${repoName}` : "";
  const badges = renderBadges(factSheet, slug, repoStructure);

  const parts = [
    `<div align="center">`,
    ``,
    `<img src="https://capsule-render.vercel.app/api?type=waving&color=0:${hex1},100:${hex2}&height=140&section=header" alt="Decorative gradient banner" width="100%" />`,
    ``,
    `# ${repoName || "Project"}`,
    ``,
    `{{PROSE:tagline}}`,
  ];

  if (badges) {
    parts.push(``, badges);
  }

  parts.push(``, `</div>`);
  return { markdown: parts.join("\n"), colors: [hex1, hex2] };
}

export function renderBadges(factSheet, repoSlug, repoStructure = "") {
  if (!repoSlug) return "";
  const badges = [
    `![Last Commit](https://img.shields.io/github/last-commit/${repoSlug}?style=flat-square)`,
    `![Top Language](https://img.shields.io/github/languages/top/${repoSlug}?style=flat-square)`,
  ];

  const hasLicenseFile = /\bLICENSE(?:\.\w+)?\b/i.test(repoStructure);
  if (factSheet.hasLicense || hasLicenseFile) {
    badges.push(
      `![License](https://img.shields.io/github/license/${repoSlug}?style=flat-square)`,
    );
  }

  if (factSheet.hasCI && factSheet.ciWorkflowFile) {
    const safeWorkflow = encodeURIComponent(
      factSheet.ciWorkflowFile.split("/").pop(),
    );
    badges.push(
      `![Build](https://img.shields.io/github/actions/workflow/status/${repoSlug}/${safeWorkflow}?style=flat-square)`,
    );
  }

  return badges.slice(0, 6).join(" ");
}

export function renderTechStack(factSheet) {
  const stack = factSheet.stack || [];
  if (stack.length < 2) return "";

  const grouped = new Map();
  const seenTech = new Set();

  for (const item of stack.slice(0, 12)) {
    const key = item.name.trim().toLowerCase();
    if (seenTech.has(key)) continue;
    seenTech.add(key);

    const known = findTechBadge(item.name);
    const layer = known?.layer || item.role || "Core";
    if (!grouped.has(layer)) grouped.set(layer, []);
    grouped.get(layer).push(renderTechBadgeMarkdown(item.name));
  }

  if (grouped.size === 0) return "";

  const rows = [...grouped.entries()].map(
    ([layer, badges]) => `| ${layer} | ${badges.join(" ")} |`,
  );

  return [
    `## Tech Stack`,
    ``,
    `| Layer | Technologies |`,
    `| --- | --- |`,
    ...rows,
  ].join("\n");
}

function topModuleOf(filePath) {
  const parts = String(filePath || "")
    .replace(/\\/g, "/")
    .split("/")
    .filter(Boolean);
  if (parts.length <= 1) return parts[0] || "root";
  return parts.slice(0, 2).join("/");
}

/**
 * Deterministically build a Mermaid flowchart from real symbolEdges (aggregated
 * at top-level dirs, <=12 nodes) enriched only with labels from factSheet.
 */
export function renderMermaid(factSheet, symbolEdges = []) {
  const labelByPath = new Map();
  for (const node of factSheet.mermaidNodes || []) {
    if (node.filePath && node.label) {
      labelByPath.set(
        node.filePath.replace(/\\/g, "/"),
        sanitizeLabel(node.label),
      );
      labelByPath.set(topModuleOf(node.filePath), sanitizeLabel(node.label));
    }
  }

  const edgeCounts = new Map();
  const nodeDegree = new Map();

  for (const edge of symbolEdges || []) {
    const fromMod = topModuleOf(edge.fromFile);
    const toMod = topModuleOf(edge.toFile);
    if (!fromMod || !toMod || fromMod === toMod) continue;

    const key = `${fromMod}->${toMod}`;
    edgeCounts.set(key, (edgeCounts.get(key) || 0) + 1);
    nodeDegree.set(fromMod, (nodeDegree.get(fromMod) || 0) + 1);
    nodeDegree.set(toMod, (nodeDegree.get(toMod) || 0) + 1);
  }

  // Fallback to factSheet edges only when graph has <2 nodes (still strictly
  // anchored to factSheet.mermaidNodes filePath entries)
  if (nodeDegree.size >= 2 && edgeCounts.size >= 1) {
    const topNodes = [...nodeDegree.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([mod]) => mod);
    const allowed = new Set(topNodes);

    const idMap = new Map();
    const usedIds = new Set();
    for (const mod of topNodes) {
      let id = sanitizeNodeId(mod);
      while (usedIds.has(id)) id += "_";
      usedIds.add(id);
      idMap.set(mod, id);
    }

    const lines = ["flowchart LR"];
    for (const mod of topNodes) {
      const id = idMap.get(mod);
      const label = labelByPath.get(mod) || sanitizeLabel(mod);
      lines.push(`  ${id}["${label}"]`);
    }

    const seenEdges = new Set();
    for (const [pair] of edgeCounts.entries()) {
      const [fromMod, toMod] = pair.split("->");
      if (!allowed.has(fromMod) || !allowed.has(toMod)) continue;
      const edgeLine = `  ${idMap.get(fromMod)} -->|"imports"| ${idMap.get(toMod)}`;
      if (!seenEdges.has(edgeLine)) {
        seenEdges.add(edgeLine);
        lines.push(edgeLine);
      }
      if (seenEdges.size >= 18) break;
    }

    const legend = topNodes.map(
      (mod) => `- \`${idMap.get(mod)}\` — \`${mod}\``,
    );

    return [
      `## Architecture`,
      ``,
      `{{PROSE:howItWorks}}`,
      ``,
      "```mermaid",
      ...lines,
      "```",
      ``,
      ...legend,
    ].join("\n");
  }

  const factNodes = (factSheet.mermaidNodes || []).slice(0, 12);
  if (factNodes.length < 3 || (factSheet.mermaidEdges || []).length < 1) {
    return "";
  }

  const idByRaw = new Map();
  const usedIds = new Set();
  for (const n of factNodes) {
    let id = sanitizeNodeId(n.id);
    while (usedIds.has(id)) id += "_";
    usedIds.add(id);
    idByRaw.set(n.id, {
      id,
      label: sanitizeLabel(n.label),
      filePath: n.filePath,
    });
  }

  const mermaidLines = ["flowchart LR"];
  for (const info of idByRaw.values()) {
    mermaidLines.push(`  ${info.id}["${info.label}"]`);
  }
  for (const edge of factSheet.mermaidEdges || []) {
    const from = idByRaw.get(edge.from);
    const to = idByRaw.get(edge.to);
    if (!from || !to || from.id === to.id) continue;
    const edgeLabel = sanitizeLabel(edge.label || "uses");
    mermaidLines.push(`  ${from.id} -->|"${edgeLabel}"| ${to.id}`);
  }

  if (mermaidLines.length <= factNodes.length + 1) return "";

  const legend = [...idByRaw.values()].map(
    (info) => `- \`${info.id}\` — \`${info.filePath}\``,
  );

  return [
    `## Architecture`,
    ``,
    `{{PROSE:howItWorks}}`,
    ``,
    "```mermaid",
    ...mermaidLines,
    "```",
    ``,
    ...legend,
  ].join("\n");
}

export function renderAnnotatedTree(repoStructure = "") {
  if (!repoStructure || repoStructure === "(not available)") return "";
  const lines = repoStructure.split("\n").filter(Boolean);
  // Keep depth <= 2 (entries with at most one indentation group of 4 chars)
  const pruned = lines.filter((line) => !/^(?:│ {3}| {4}){2}/.test(line));
  const body = (pruned.length > 0 ? pruned : lines).slice(0, 40).join("\n");

  return [
    `## Project Structure`,
    ``,
    `<details>`,
    `<summary>Directory layout (depth 2)</summary>`,
    ``,
    "```",
    body,
    "```",
    ``,
    `</details>`,
  ].join("\n");
}

export function renderEnvVarTable(factSheet) {
  const vars = factSheet.envVars || [];
  if (vars.length === 0) return "";

  const rows = vars.map(
    (v) =>
      `| \`${v.name}\` | ${v.defaultValue ? `\`${v.defaultValue}\`` : "—"} | ${v.description || (v.defaultValue ? "Optional environment variable (has default)" : "Environment variable referenced in repository")} |`,
  );

  return [
    `## Configuration`,
    ``,
    `<details>`,
    `<summary>Environment variables (${vars.length})</summary>`,
    ``,
    `| Variable | Default | Description |`,
    `| --- | --- | --- |`,
    ...rows,
    ``,
    `</details>`,
  ].join("\n");
}

export function renderApiTable(factSheet) {
  const routes = factSheet.apiRoutes || [];
  if (routes.length === 0) return "";

  const rows = routes.map(
    (r) =>
      `| \`${r.method.toUpperCase()}\` | \`${r.path}\` | ${r.description || ""} |`,
  );

  return [
    `## API Reference`,
    ``,
    `<details>`,
    `<summary>Endpoints (${routes.length})</summary>`,
    ``,
    `| Method | Path | Description |`,
    `| --- | --- | --- |`,
    ...rows,
    ``,
    `</details>`,
  ].join("\n");
}

function stripLineSuffix(evidence) {
  return String(evidence || "")
    .replace(/:\d+(?::\d+)?$/, "")
    .trim();
}

function inferInstallCommand(factSheet, manifestFiles = {}) {
  const explicitInstall = (factSheet.entryPoints || []).find(
    (e) => e.scriptKey === "install" && !/=/.test(e.command),
  )?.command;
  if (explicitInstall) return explicitInstall;

  const paths = Object.keys(manifestFiles || {}).map((p) => p.toLowerCase());
  const pkgRaw = Object.entries(manifestFiles || {}).find(([p]) =>
    p.toLowerCase().endsWith("package.json"),
  )?.[1];

  if (
    paths.some((p) => p.endsWith("pnpm-workspace.yaml")) ||
    (pkgRaw && /"pnpm@/i.test(pkgRaw))
  ) {
    return "pnpm install";
  }
  if (pkgRaw) return "npm install";
  if (
    paths.some((p) => p.endsWith("pyproject.toml") || p.endsWith("setup.py"))
  ) {
    return "pip install -e .";
  }
  if (paths.some((p) => p.endsWith("requirements.txt"))) {
    return "pip install -r requirements.txt";
  }
  return "";
}

function renderInstallation(factSheet, repoSlug, manifestFiles = {}) {
  const cloneLines = repoSlug
    ? [
        `git clone https://github.com/${repoSlug}.git`,
        `cd ${repoSlug.split("/").pop()}`,
      ]
    : [];
  const installCmd = inferInstallCommand(factSheet, manifestFiles);

  if (cloneLines.length === 0 && !installCmd) return "";

  const block = [...cloneLines, ...(installCmd ? [installCmd] : [])];

  return [`## Installation`, ``, "```bash", ...block, "```"].join("\n");
}

function resolveVerifiedEntryFile(
  factSheet,
  repoTreePaths = [],
  manifestFiles = {},
) {
  const treeSet = new Set(repoTreePaths);
  const pkgRaw = manifestFiles?.["package.json"];
  if (typeof pkgRaw === "string") {
    try {
      const pkg = JSON.parse(pkgRaw);
      const candidates = [
        pkg.main,
        pkg.module,
        typeof pkg.exports === "string" ? pkg.exports : null,
      ].filter((v) => typeof v === "string" && v.trim());
      for (const raw of candidates) {
        const clean = raw.replace(/^\.\//, "");
        if (treeSet.has(clean)) return clean;
        if (treeSet.has(`${clean}.js`)) return `${clean}.js`;
      }
    } catch {
      // Ignore malformed JSON manifest
    }
  }

  for (const edgeNode of factSheet?.mermaidNodes || []) {
    const clean = stripLineSuffix(edgeNode.filePath);
    if (clean && treeSet.has(clean)) return clean;
  }

  return (
    repoTreePaths.find(
      (p) =>
        /(?:^|\/)(?:index|main|app|server|bottle|cli|application|__init__)\.(?:mjs|cjs|js|ts|py|go|rs)$/i.test(
          p,
        ) && !/(?:^|\/)(?:test|tests|__tests__|spec)\//i.test(p),
    ) || null
  );
}

function renderUsage(
  factSheet,
  { repoTreePaths = [], manifestFiles = {} } = {},
) {
  const entries = (factSheet.entryPoints || [])
    .filter(
      (e) =>
        e.command && !/^[a-z0-9_-]+=[a-z0-9_.:-]+$/i.test(e.command.trim()),
    )
    .slice(0, 5);

  if (entries.length === 0) {
    const entryFile = resolveVerifiedEntryFile(
      factSheet,
      repoTreePaths,
      manifestFiles,
    );
    if (!entryFile) return "";
    return [
      `## Usage`,
      ``,
      `- Import or invoke the module from \`${entryFile}\`.`,
    ].join("\n");
  }

  const blocks = entries.map((e) => {
    const fileOnly = stripLineSuffix(e.evidence);
    return fileOnly
      ? `- \`${e.command}\` — defined in \`${fileOnly}\``
      : `- \`${e.command}\``;
  });

  return [`## Usage`, ``, ...blocks].join("\n");
}

function renderScreenshots(repoTreePaths = []) {
  const images = repoTreePaths
    .filter((p) => {
      const ext = p.split(".").pop()?.toLowerCase() || "";
      return (
        IMAGE_EXTENSIONS.has(ext) &&
        !/favicon|android-chrome|apple-touch-icon/i.test(p)
      );
    })
    .slice(0, 4);

  if (images.length === 0) return "";

  const lines = images.map((imgPath) => {
    const label = imgPath.split("/").pop();
    return `![${label}](${imgPath})`;
  });

  return [`## Screenshots`, ``, ...lines].join("\n");
}

function renderTests(factSheet) {
  if (!factSheet.hasTests) return "";
  const testEntry = (factSheet.entryPoints || []).find(
    (e) =>
      e.scriptKey === "test" ||
      /\b(test|vitest|jest|pytest)\b/i.test(e.command),
  );
  if (!testEntry) return "";

  return [`## Tests`, ``, "```bash", testEntry.command, "```"].join("\n");
}

function renderLicense(factSheet) {
  if (!factSheet.hasLicense) return "";
  return [
    `## License`,
    ``,
    factSheet.licenseType
      ? `Licensed under the **${factSheet.licenseType}** license.`
      : `See the \`LICENSE\` file for license details.`,
  ].join("\n");
}

function buildTableOfContents(sectionsMarkdown) {
  const h2Matches = [...sectionsMarkdown.matchAll(/^## (.+)$/gm)].map((m) =>
    m[1].trim(),
  );
  if (h2Matches.length < 5) return "";

  const items = h2Matches.map((title) => {
    const anchor = title
      .toLowerCase()
      .replace(/[^\w\s-]/g, "")
      .replace(/\s+/g, "-");
    return `- [${title}](#${anchor})`;
  });

  return [`## Table of Contents`, ``, ...items].join("\n");
}

export function assembleDraft({
  factSheet,
  repoOwner,
  repoName,
  repoStructure = "",
  symbolEdges = [],
  repoTreePaths = [],
  manifestFiles = {},
}) {
  const repoSlug = repoOwner && repoName ? `${repoOwner}/${repoName}` : "";
  const header = renderHeader(factSheet, {
    repoOwner,
    repoName,
    repoStructure,
  });

  const sectionBuilders = {
    overview: () => `## Overview\n\n{{PROSE:overview}}`,
    features: () =>
      (factSheet.features || []).length > 0
        ? `## Features\n\n{{PROSE:features}}`
        : "",
    techStack: () => renderTechStack(factSheet),
    screenshots: () => renderScreenshots(repoTreePaths),
    architecture: () => renderMermaid(factSheet, symbolEdges),
    installation: () => renderInstallation(factSheet, repoSlug, manifestFiles),
    configuration: () => renderEnvVarTable(factSheet),
    usage: () => renderUsage(factSheet, { repoTreePaths, manifestFiles }),
    apiRoutes: () => renderApiTable(factSheet),
    structure: () => renderAnnotatedTree(repoStructure),
    tests: () => renderTests(factSheet),
    license: () => renderLicense(factSheet),
  };

  const order =
    SECTION_ORDER_BY_TYPE[factSheet.projectType] ||
    SECTION_ORDER_BY_TYPE.unknown;

  const renderedSections = order
    .map((key) => sectionBuilders[key]?.() || "")
    .filter(Boolean);

  const bodyText = renderedSections.join("\n\n");
  const toc = buildTableOfContents(bodyText);

  const footer = `<img src="https://capsule-render.vercel.app/api?type=waving&color=0:${header.colors[0]},100:${header.colors[1]}&height=100&section=footer" alt="" width="100%" />`;

  const draft = [header.markdown, toc, bodyText, footer]
    .filter(Boolean)
    .join("\n\n");

  const slots = ["tagline", "overview"];
  if ((factSheet.features || []).length > 0) slots.push("features");
  if (draft.includes("{{PROSE:howItWorks}}")) slots.push("howItWorks");

  return { draft, slots };
}

export function mergeProseSlots(draft, prose, factSheet) {
  let output = draft;

  output = output.replace(
    "{{PROSE:tagline}}",
    (prose.tagline || "").trim() || "Software repository documentation.",
  );
  output = output.replace("{{PROSE:overview}}", (prose.overview || "").trim());
  output = output.replace(
    "{{PROSE:howItWorks}}",
    (prose.howItWorks || "").trim(),
  );

  const features = factSheet?.features || [];
  const proseFeatures = Array.isArray(prose.features) ? prose.features : [];
  const featureLines = features.map((f, idx) => {
    const match = proseFeatures.find((pf) => pf.index === idx);
    const text = (match?.text || f.description || "").trim();
    return `- ${text}`;
  });

  output = output.replace("{{PROSE:features}}", featureLines.join("\n"));
  return output.replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/**
 * Render a purely deterministic README without prose slots when LLM fact
 * extraction fails after its bounded compact retry.
 */
export function renderDeterministicOnlyReadme({
  factSheet,
  repoOwner,
  repoName,
  repoStructure = "",
  symbolEdges = [],
  repoTreePaths = [],
  manifestFiles = {},
}) {
  const { draft } = assembleDraft({
    factSheet,
    repoOwner,
    repoName,
    repoStructure,
    symbolEdges,
    repoTreePaths,
    manifestFiles,
  });

  const stackNames = (factSheet?.stack || [])
    .map((s) => s.name)
    .filter(Boolean);
  const overviewText =
    stackNames.length > 0
      ? `${repoName || "This project"} uses ${stackNames.join(", ")} as documented in repository manifests.`
      : `Repository documentation generated deterministically from ${repoName || "project"} manifests and source structure.`;

  return mergeProseSlots(
    draft,
    {
      tagline: `${repoName || "Repository"} technical documentation.`,
      overview: overviewText,
      features: (factSheet?.features || []).map((f, index) => ({
        index,
        text: f.description,
      })),
      howItWorks:
        "Module relationships extracted from repository source imports.",
    },
    factSheet,
  );
}

/**
 * Build structured evidence sidecar mapping user-facing README claims to exact
 * `file:line` citations so user-facing READMEs stay clean while gates, repairer,
 * and judge can verify every line citation.
 */
export function buildEvidenceSidecar({
  repoName,
  arm = "rag",
  factSheet = null,
}) {
  return {
    repoName: repoName || "unknown",
    arm,
    generatedAt: new Date().toISOString(),
    projectType: factSheet?.projectType || "unknown",
    features: (factSheet?.features || []).map((f, index) => ({
      index,
      description: f.description,
      evidence: f.evidence,
    })),
    entryPoints: (factSheet?.entryPoints || []).map((e) => ({
      command: e.command,
      scriptKey: e.scriptKey || null,
      evidence: e.evidence,
    })),
    stack: factSheet?.stack || [],
    envVars: factSheet?.envVars || [],
    apiRoutes: factSheet?.apiRoutes || [],
  };
}
