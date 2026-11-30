import { containsSecrets } from "./secret.scanner.js";

const ALLOWED_LINK_HOSTS = new Set([
  "github.com",
  "www.github.com",
  "raw.githubusercontent.com",
  "avatars.githubusercontent.com",
  "user-images.githubusercontent.com",
  "img.shields.io",
  "capsule-render.vercel.app",
  "npmjs.com",
  "www.npmjs.com",
  "pypi.org",
  "pkg.go.dev",
  "crates.io",
  "pushdoc.online",
]);

const STANDARD_OS_ENV_VARS = new Set([
  "PATH",
  "HOME",
  "USER",
  "PWD",
  "SHELL",
  "TERM",
  "LANG",
  "CI",
  "NODE_ENV",
]);

const BUILTIN_PM_VERBS = new Set([
  "install",
  "i",
  "ci",
  "add",
  "remove",
  "rm",
  "uninstall",
  "update",
  "up",
  "upgrade",
  "init",
  "create",
  "exec",
  "dlx",
  "publish",
  "login",
  "logout",
  "version",
  "audit",
  "outdated",
  "help",
]);

function buildKnownPathSets({
  repoTreePaths = [],
  repoStructure = "",
  ragContext = {},
}) {
  const exactPaths = new Set();
  const dirPrefixes = new Set();

  const register = (p) => {
    if (!p || typeof p !== "string") return;
    const clean = p.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    if (!clean) return;
    exactPaths.add(clean);
    const parts = clean.split("/");
    for (let i = 1; i < parts.length; i++) {
      dirPrefixes.add(parts.slice(0, i).join("/"));
    }
  };

  for (const p of repoTreePaths) register(p);
  for (const c of ragContext.retrievedChunks || []) register(c.filePath);
  for (const f of ragContext.changedFiles || []) register(f.path);

  if (repoStructure) {
    for (const line of repoStructure.split("\n")) {
      const m = line.match(/[├└]──\s+(.+)$/);
      if (m) register(m[1].trim());
    }
  }

  return { exactPaths, dirPrefixes };
}

function pathExists(candidate, { exactPaths, dirPrefixes }) {
  if (!candidate) return true;
  const cleaned = candidate
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/:\d+(?::\d+)?$/, "")
    .replace(/\/+$/, "");
  if (!cleaned) return true;

  if (exactPaths.has(cleaned) || dirPrefixes.has(cleaned)) return true;
  // Basename match for root or unique files mentioned without prefix
  if (!cleaned.includes("/")) {
    for (const p of exactPaths) {
      if (p === cleaned || p.endsWith(`/${cleaned}`)) return true;
    }
  }
  return false;
}

export function checkMentionedPathsExist(
  readme,
  { repoTreePaths = [], repoStructure = "", ragContext = {} } = {},
) {
  const pathSets = buildKnownPathSets({
    repoTreePaths,
    repoStructure,
    ragContext,
  });
  if (pathSets.exactPaths.size === 0 && pathSets.dirPrefixes.size === 0) {
    return { gate: "paths", severity: "item", passed: true, issues: [] };
  }

  const issues = [];
  const seen = new Set();
  // Strip fenced mermaid/bash URLs first by inspecting inline code spans `path/to/file.ext`
  const inlineCodeRe = /`([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+(?::\d+)?)`/g;
  let match;
  while ((match = inlineCodeRe.exec(readme)) !== null) {
    const token = match[1];
    if (
      token.startsWith("http") ||
      token.startsWith("api/") ||
      token.startsWith("v1/")
    )
      continue;
    // Skip MIME types or npm scopes like @ai-sdk/google
    if (token.includes("@") || /^(?:application|text|image)\//.test(token))
      continue;
    if (!/\.[a-z0-9]{1,8}(?::\d+)?$|\/$/.test(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);

    if (!pathExists(token, pathSets)) {
      issues.push({
        target: token,
        message: `Path "${token}" does not exist in repository tree`,
      });
    }
  }

  return {
    gate: "paths",
    severity: "item",
    passed: issues.length === 0,
    issues,
  };
}

function collectPackageScripts(ragContext = {}) {
  const scripts = new Set();
  let foundAnyPackageJson = false;

  const inspectContent = (filePath, content) => {
    if (!filePath?.toLowerCase().endsWith("package.json") || !content) return;
    try {
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed === "object" && parsed.scripts) {
        foundAnyPackageJson = true;
        for (const key of Object.keys(parsed.scripts)) {
          scripts.add(key);
        }
      }
    } catch {
      // Partial chunk of package.json — fallback regex scan for "scripts"
      const m = content.match(/"scripts"\s*:\s*\{([^}]+)\}/);
      if (m) {
        foundAnyPackageJson = true;
        for (const keyMatch of m[1].matchAll(/"([A-Za-z0-9:_-]+)"\s*:/g)) {
          scripts.add(keyMatch[1]);
        }
      }
    }
  };

  for (const [filePath, content] of Object.entries(
    ragContext.manifestFiles || {},
  )) {
    inspectContent(filePath, content);
  }
  for (const chunk of ragContext.retrievedChunks || []) {
    inspectContent(chunk.filePath, chunk.content);
  }

  return { scripts, foundAnyPackageJson };
}

export function checkNpmScriptsExist(readme, { ragContext = {} } = {}) {
  const { scripts, foundAnyPackageJson } = collectPackageScripts(ragContext);
  if (!foundAnyPackageJson) {
    return { gate: "commands", severity: "item", passed: true, issues: [] };
  }

  const issues = [];
  const seen = new Set();
  const cmdRe = /\b(?:npm|pnpm|yarn)\s+(?:run\s+)?([A-Za-z0-9:_-]+)/g;
  let match;

  while ((match = cmdRe.exec(readme)) !== null) {
    const scriptName = match[1];
    if (BUILTIN_PM_VERBS.has(scriptName) || scriptName.startsWith("-"))
      continue;
    // `npm start` / `npm test` are only valid if present in scripts (usually yes, check both)
    if (seen.has(scriptName)) continue;
    seen.add(scriptName);

    if (!scripts.has(scriptName)) {
      issues.push({
        target: match[0],
        message: `Command "${match[0]}" references script "${scriptName}" not found in package.json`,
      });
    }
  }

  return {
    gate: "commands",
    severity: "item",
    passed: issues.length === 0,
    issues,
  };
}

export function checkEnvVarsGrounded(readme, { ragContext = {} } = {}) {
  const corpus = [
    ...Object.values(ragContext.manifestFiles || {}),
    ...(ragContext.retrievedChunks || []).map((c) => c.content || ""),
    ...(ragContext.changedFiles || []).map((f) => f.content || ""),
  ].join("\n");

  if (!corpus.trim()) {
    return { gate: "envVars", severity: "item", passed: true, issues: [] };
  }

  const issues = [];
  const seen = new Set();

  const recordCandidate = (varName) => {
    if (!varName || STANDARD_OS_ENV_VARS.has(varName) || seen.has(varName)) {
      return;
    }
    seen.add(varName);
    const exactVarRe = new RegExp(`\\b${varName}\\b`);
    if (!exactVarRe.test(corpus)) {
      issues.push({
        target: varName,
        message: `Environment variable "${varName}" not found in scanned code or .env.example`,
      });
    }
  };

  // Scan process.env.X anywhere in the README
  for (const m of readme.matchAll(/\bprocess\.env\.([A-Z][A-Z0-9_]{2,})\b/g)) {
    recordCandidate(m[1]);
  }

  // Scan markdown table first-column keys ONLY inside ## Configuration / ## Environment Variables
  // so HTTP methods like | `GET` | in ## API Reference are never misread as env vars.
  const configSection =
    readme.match(
      /## (?:Configuration|Environment Variables)\s+([\s\S]*?)(?=\n## |\n<img|$)/i,
    )?.[1] || "";
  for (const m of configSection.matchAll(/\|\s*`([A-Z][A-Z0-9_]{2,})`\s*\|/g)) {
    recordCandidate(m[1]);
  }

  return {
    gate: "envVars",
    severity: "item",
    passed: issues.length === 0,
    issues,
  };
}

export function checkLinkAllowlist(
  readme,
  { existingReadme = "", ragContext = {} } = {},
) {
  const existingCorpus = [
    existingReadme || "",
    ...Object.values(ragContext.manifestFiles || {}),
    ...(ragContext.retrievedChunks || []).map((c) => c.content || ""),
    ...(ragContext.changedFiles || []).map((f) => f.content || ""),
  ].join("\n");

  const issues = [];
  const seen = new Set();
  const urlRe = /https?:\/\/[^\s)>\]"'`]+/gi;
  let match;

  while ((match = urlRe.exec(readme)) !== null) {
    const rawUrl = match[0].replace(/[.,;]+$/, "");
    if (seen.has(rawUrl)) continue;
    seen.add(rawUrl);

    if (existingCorpus.includes(rawUrl)) continue;

    let hostname = "";
    try {
      hostname = new URL(rawUrl).hostname.toLowerCase();
    } catch {
      issues.push({ target: rawUrl, message: `Malformed URL: ${rawUrl}` });
      continue;
    }

    if (hostname === "localhost" || hostname === "127.0.0.1") continue;

    if (!ALLOWED_LINK_HOSTS.has(hostname)) {
      issues.push({
        target: rawUrl,
        message: `External URL host "${hostname}" is not in the allowlist or existing repo links`,
      });
    }
  }

  return {
    gate: "links",
    severity: "item",
    passed: issues.length === 0,
    issues,
  };
}

export function checkNoInlineLineReferences(readme) {
  const issues = [];
  const lineRefRe = /`([A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,8}):(\d+(?::\d+)?)`/g;
  const seen = new Set();
  let m;
  while ((m = lineRefRe.exec(readme || "")) !== null) {
    const token = m[0].slice(1, -1);
    if (seen.has(token)) continue;
    seen.add(token);
    issues.push({
      target: token,
      message: `Inline file:line reference "${token}" should live in evidence sidecar rather than README text`,
    });
  }
  return {
    gate: "inlineLineRefs",
    severity: "item",
    passed: issues.length === 0,
    issues,
  };
}

export function checkFeatureEvidence(
  readme,
  {
    factSheet = null,
    evidenceSidecar = null,
    repoTreePaths = [],
    repoStructure = "",
    ragContext = {},
  } = {},
) {
  const sidecarFeatures =
    evidenceSidecar?.features || factSheet?.features || null;
  if (!sidecarFeatures) {
    return { gate: "features", severity: "item", passed: true, issues: [] };
  }

  const pathSets = buildKnownPathSets({
    repoTreePaths,
    repoStructure,
    ragContext,
  });
  const issues = [];
  const featureMatch = readme.match(
    /## Features\s+([\s\S]*?)(?=\n## |\n<img|$)/,
  );
  if (featureMatch) {
    const lines = featureMatch[1]
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.startsWith("- "));

    lines.forEach((line, idx) => {
      const sidecarEntry = sidecarFeatures[idx] || null;
      const ev = sidecarEntry?.evidence || "";
      const inlineMatch = line.match(/`([^`]+:\d+)`/);
      const citation = ev || (inlineMatch ? inlineMatch[1] : "");

      if (!citation || !/^.+:\d+(?::\d+)?$/.test(citation)) {
        issues.push({
          target: line,
          message: "Feature bullet is missing file:line evidence in sidecar",
        });
        return;
      }

      if (pathSets.exactPaths.size > 0 && !pathExists(citation, pathSets)) {
        issues.push({
          target: citation,
          message: `Sidecar feature evidence path "${citation}" does not exist in repository`,
        });
      }
    });
  }

  return {
    gate: "features",
    severity: "item",
    passed: issues.length === 0,
    issues,
  };
}

export function checkMermaidValidity(readme) {
  const issues = [];
  const blocks = [...readme.matchAll(/```mermaid\s*\n([\s\S]*?)```/g)];
  const VALID_MERMAID_HEADER_RE =
    /^(?:flowchart\s+(?:LR|TD|TB|RL|BT)|graph\s+(?:LR|TD|TB|RL|BT)|sequenceDiagram|erDiagram)\b/;

  for (const [, body] of blocks) {
    const trimmedLines = body
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("%%"));

    if (
      trimmedLines.length === 0 ||
      !VALID_MERMAID_HEADER_RE.test(trimmedLines[0])
    ) {
      issues.push({
        target: "mermaid",
        message: "Mermaid diagram missing valid diagram type declaration",
      });
    }

    const nodeMatches = [...body.matchAll(/^\s*([A-Za-z0-9_]+)\s*\[/gm)];
    if (nodeMatches.length > 12) {
      issues.push({
        target: "mermaid",
        message: `Mermaid diagram has ${nodeMatches.length} nodes (max 12)`,
      });
    }

    for (const [, id] of nodeMatches) {
      if (id.toLowerCase() === "end") {
        issues.push({
          target: id,
          message: `Mermaid diagram uses reserved keyword "end" as a node id`,
        });
      }
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(id)) {
        issues.push({
          target: id,
          message: `Mermaid node id "${id}" is not sanitized`,
        });
      }
    }

    for (const line of trimmedLines.slice(1)) {
      if (line === "end" || /^subgraph\b/.test(line)) continue;
      const quoteCount = (line.match(/"/g) || []).length;
      if (quoteCount % 2 !== 0) {
        issues.push({
          target: line,
          message: "Mermaid line has unbalanced double quotes",
        });
      }
      const openBrackets = (line.match(/\[/g) || []).length;
      const closeBrackets = (line.match(/\]/g) || []).length;
      if (openBrackets !== closeBrackets) {
        issues.push({
          target: line,
          message: "Mermaid line has unbalanced brackets",
        });
      }
    }
  }

  return {
    gate: "mermaid",
    severity: "item",
    passed: issues.length === 0,
    issues,
  };
}

const REQUIRED_SECTIONS_BY_TYPE = {
  "web-app": [
    {
      name: "Overview",
      patterns: [/^overview$/i, /^about$/i, /^summary$/i, /^introduction$/i],
    },
    {
      name: "Installation or Usage",
      patterns: [
        /^installation$/i,
        /^getting started$/i,
        /^setup$/i,
        /^usage$/i,
        /^quick start$/i,
      ],
    },
    {
      name: "Features or Tech Stack",
      patterns: [/^features$/i, /^tech stack$/i, /^stack$/i],
    },
  ],
  api: [
    {
      name: "Overview",
      patterns: [/^overview$/i, /^about$/i, /^summary$/i, /^introduction$/i],
    },
    {
      name: "Installation or Usage",
      patterns: [
        /^installation$/i,
        /^getting started$/i,
        /^setup$/i,
        /^usage$/i,
        /^quick start$/i,
      ],
    },
    {
      name: "Features or Architecture",
      patterns: [
        /^features$/i,
        /^architecture$/i,
        /^api reference$/i,
        /^endpoints$/i,
      ],
    },
  ],
  library: [
    {
      name: "Overview",
      patterns: [/^overview$/i, /^about$/i, /^summary$/i, /^introduction$/i],
    },
    {
      name: "Installation or Usage",
      patterns: [
        /^installation$/i,
        /^getting started$/i,
        /^setup$/i,
        /^usage$/i,
        /^quick start$/i,
        /^api/i,
      ],
    },
  ],
  cli: [
    {
      name: "Overview",
      patterns: [/^overview$/i, /^about$/i, /^summary$/i, /^introduction$/i],
    },
    {
      name: "Installation or Usage",
      patterns: [
        /^installation$/i,
        /^getting started$/i,
        /^setup$/i,
        /^usage$/i,
        /^commands$/i,
      ],
    },
  ],
  ml: [
    {
      name: "Overview",
      patterns: [/^overview$/i, /^about$/i, /^summary$/i, /^introduction$/i],
    },
    {
      name: "Installation or Usage",
      patterns: [
        /^installation$/i,
        /^getting started$/i,
        /^setup$/i,
        /^usage$/i,
      ],
    },
  ],
  unknown: [
    {
      name: "Overview",
      patterns: [/^overview$/i, /^about$/i, /^summary$/i, /^introduction$/i],
    },
    {
      name: "Installation or Usage",
      patterns: [
        /^installation$/i,
        /^getting started$/i,
        /^setup$/i,
        /^usage$/i,
      ],
    },
  ],
};

function githubHeadingAnchor(headingText) {
  return String(headingText || "")
    .trim()
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-");
}

function isAllowedBadgeUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "capsule-render.vercel.app") {
    return parsed.pathname === "/api";
  }
  if (host === "img.shields.io") {
    return (
      parsed.pathname.startsWith("/badge/") ||
      /^\/github\/(?:last-commit|languages\/top|license|actions\/workflow\/status)\/[^/]+\/[^/]+/.test(
        parsed.pathname,
      )
    );
  }
  return false;
}

/**
 * Free deterministic README structural & quality checks:
 *   - required sections per project type (when factSheet.projectType provided)
 *   - no empty sections
 *   - TOC / internal #anchor links resolve
 *   - badges match allowed shields.io / capsule-render templates
 *   - Mermaid node IDs & syntax valid without DOM
 *   - README length within bounds (200..30000 chars)
 */
export function runQualityChecks(
  readme,
  { projectType = null, minLength = 200, maxLength = 30_000 } = {},
) {
  const issues = [];
  const text = String(readme || "");

  if (text.trim().length < minLength || text.trim().length > maxLength) {
    issues.push({
      target: "length",
      message: `README length ${text.trim().length} chars outside bounds (${minLength}..${maxLength})`,
    });
  }

  // Parse headings and verify no empty sections (ignore code blocks)
  const lines = text.split(/\r?\n/);
  let inFence = false;
  const headings = [];
  let activeSection = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) {
      inFence = !inFence;
      if (activeSection) activeSection.hasContent = true;
      continue;
    }
    if (inFence) {
      if (activeSection && trimmed) activeSection.hasContent = true;
      continue;
    }
    const hMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      if (
        activeSection &&
        activeSection.level === 2 &&
        !activeSection.hasContent
      ) {
        issues.push({
          target: activeSection.title,
          message: `Empty section "## ${activeSection.title}"`,
        });
      }
      const title = hMatch[2].trim();
      const entry = {
        level: hMatch[1].length,
        title,
        anchor: githubHeadingAnchor(title),
        hasContent: false,
      };
      headings.push(entry);
      activeSection = entry;
      continue;
    }

    if (
      activeSection &&
      trimmed &&
      !/^<img\s+src="https:\/\/capsule-render\.vercel\.app/i.test(trimmed)
    ) {
      activeSection.hasContent = true;
    }
  }
  if (activeSection && activeSection.level === 2 && !activeSection.hasContent) {
    issues.push({
      target: activeSection.title,
      message: `Empty section "## ${activeSection.title}"`,
    });
  }

  // Check TOC & internal anchor links resolve
  const anchorSet = new Set(headings.map((h) => h.anchor));
  for (const m of text.matchAll(/\[[^\]]+\]\(#([^)\s]+)\)/g)) {
    const targetAnchor = m[1].toLowerCase();
    if (!anchorSet.has(targetAnchor)) {
      issues.push({
        target: `#${targetAnchor}`,
        message: `Broken TOC/internal anchor link "#${targetAnchor}"`,
      });
    }
  }

  // Check shields.io / capsule-render badges come from allowed templates
  for (const m of text.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g)) {
    const url = m[1];
    if (url.includes("shields.io") || url.includes("capsule-render")) {
      if (!isAllowedBadgeUrl(url)) {
        issues.push({
          target: url,
          message: `Disallowed or non-template badge URL "${url}"`,
        });
      }
    }
  }
  for (const m of text.matchAll(/<img[^>]+src="(https?:\/\/[^"]+)"/gi)) {
    const url = m[1];
    if (
      (url.includes("shields.io") || url.includes("capsule-render")) &&
      !isAllowedBadgeUrl(url)
    ) {
      issues.push({
        target: url,
        message: `Disallowed or non-template <img> badge URL "${url}"`,
      });
    }
  }

  // Required sections per projectType
  if (projectType) {
    const h2Titles = headings.filter((h) => h.level === 2).map((h) => h.title);
    const reqs =
      REQUIRED_SECTIONS_BY_TYPE[projectType] ||
      REQUIRED_SECTIONS_BY_TYPE.unknown;
    for (const req of reqs) {
      const present = h2Titles.some((t) => req.patterns.some((p) => p.test(t)));
      if (!present) {
        issues.push({
          target: req.name,
          message: `Missing required section "${req.name}" for projectType "${projectType}"`,
        });
      }
    }
  }

  const mermaidReport = checkMermaidValidity(text);
  issues.push(...mermaidReport.issues);

  return {
    gate: "quality",
    severity: "item",
    passed: issues.length === 0,
    issues,
  };
}

export function checkStructureAndSecrets(readme) {
  const issues = [];
  if (!readme || !readme.trim()) {
    issues.push({ target: "document", message: "Generated README is empty" });
  } else {
    const h1Count = (readme.match(/^# .+$/gm) || []).length;
    if (h1Count !== 1) {
      issues.push({
        target: "h1",
        message: `Expected exactly 1 top-level H1 heading, found ${h1Count}`,
      });
    }
    if (/\{\{PROSE:[^}]+\}\}/.test(readme)) {
      issues.push({
        target: "placeholder",
        message: "Unreplaced prose slot placeholder found in README",
      });
    }
    if (containsSecrets(readme)) {
      issues.push({
        target: "secrets",
        message: "Potential secret or credential pattern detected in README",
      });
    }
  }

  return {
    gate: "structure",
    severity: "structural",
    passed: issues.length === 0,
    issues,
  };
}

/**
 * Template-agnostic structural rubric evaluated identically across ALL arms:
 *   - has description (Overview/Introduction/About/Description heading OR H1 intro prose)
 *   - has install section (Installation/Install/Setup/Getting Started/Prerequisites)
 *   - has usage section (Usage/Quick Start/Examples/Commands/CLI/API)
 *   - no empty sections
 */
export function runRubricChecks(readme) {
  const text = String(readme || "");
  const lines = text.split(/\r?\n/);
  let inFence = false;
  let seenH1 = false;
  const sections = [];
  const introProseLines = [];
  let activeSection = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) {
      inFence = !inFence;
      if (activeSection) activeSection.bodyLines.push(trimmed);
      continue;
    }
    if (inFence) {
      if (activeSection && trimmed) activeSection.bodyLines.push(trimmed);
      continue;
    }

    const h1 = line.match(/^#\s+(.+)$/);
    if (h1) {
      seenH1 = true;
      activeSection = null;
      continue;
    }

    const hMatch = line.match(/^(#{2,3})\s+(.+)$/);
    if (hMatch) {
      const entry = {
        level: hMatch[1].length,
        title: hMatch[2].trim(),
        bodyLines: [],
      };
      sections.push(entry);
      activeSection = entry;
      continue;
    }

    if (
      trimmed &&
      !/^<img\s+src="https:\/\/capsule-render\.vercel\.app/i.test(trimmed) &&
      !/^<\/?div/i.test(trimmed)
    ) {
      if (activeSection) {
        activeSection.bodyLines.push(trimmed);
      } else if (seenH1 && !/^!\[/.test(trimmed)) {
        introProseLines.push(trimmed);
      }
    }
  }

  const h2Sections = sections.filter((s) => s.level === 2);
  const nonEmptyBody = (s) => s.bodyLines.join(" ").trim().length >= 5;

  const hasDescHeading = h2Sections.some(
    (s) =>
      /^(?:overview|introduction|about|description|summary)$/i.test(s.title) &&
      s.bodyLines.join(" ").trim().length >= 15,
  );
  const hasIntroProse = introProseLines.join(" ").trim().length >= 40;
  const hasDescription = hasDescHeading || hasIntroProse;

  const hasInstall = h2Sections.some(
    (s) =>
      /^(?:install(?:ation)?|install\s*&\s*setup|setup|getting\s+started|prerequisites|build)$/i.test(
        s.title,
      ) && nonEmptyBody(s),
  );

  const hasUsage = h2Sections.some(
    (s) =>
      /^(?:usage|quick\s*start|examples?|commands?|cli|api(?:\s+reference)?)$/i.test(
        s.title,
      ) && nonEmptyBody(s),
  );

  const emptySections = h2Sections
    .filter((s) => s.bodyLines.length === 0)
    .map((s) => s.title);
  const noEmptySections = emptySections.length === 0;

  const issues = [];
  if (!hasDescription) {
    issues.push({
      target: "description",
      message:
        "Missing repository description (Overview/Introduction/About/Description or intro prose)",
    });
  }
  if (!hasInstall) {
    issues.push({
      target: "install",
      message: "Missing installation section",
    });
  }
  if (!hasUsage) {
    issues.push({
      target: "usage",
      message: "Missing usage or examples section",
    });
  }
  for (const title of emptySections) {
    issues.push({
      target: title,
      message: `Empty section "## ${title}"`,
    });
  }

  return {
    gate: "rubric",
    severity: "item",
    passed: issues.length === 0,
    checks: {
      hasDescription,
      hasInstall,
      hasUsage,
      noEmptySections,
    },
    issues,
  };
}

/**
 * Run all free deterministic verification gates against a candidate README.
 */
export function runVerificationGates(
  readme,
  {
    repoTreePaths = [],
    repoStructure = "",
    ragContext = {},
    factSheet = null,
    evidenceSidecar = null,
    existingReadme = "",
    disallowInlineLineRefs = true,
  } = {},
) {
  const gates = [
    checkStructureAndSecrets(readme),
    checkMentionedPathsExist(readme, {
      repoTreePaths,
      repoStructure,
      ragContext,
    }),
    checkNpmScriptsExist(readme, { ragContext }),
    checkEnvVarsGrounded(readme, { ragContext }),
    checkLinkAllowlist(readme, { existingReadme, ragContext }),
    checkFeatureEvidence(readme, {
      factSheet,
      evidenceSidecar,
      repoTreePaths,
      repoStructure,
      ragContext,
    }),
    checkMermaidValidity(readme),
    ...(disallowInlineLineRefs && (evidenceSidecar || factSheet)
      ? [checkNoInlineLineReferences(readme)]
      : []),
  ];

  const failedGates = gates.filter((g) => !g.passed);
  const structuralFailed = failedGates.some((g) => g.severity === "structural");

  return {
    passed: failedGates.length === 0,
    structuralFailed,
    gates,
    failedGates,
    totalIssues: failedGates.reduce((acc, g) => acc + g.issues.length, 0),
  };
}
