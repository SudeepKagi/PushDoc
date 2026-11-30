import {
  estimateTokens,
  openaiClient as defaultOpenAI,
} from "../rag/openai.client.js";
import { extractJson } from "../llm/utils/response.js";
import { ENTRYPOINT_FILE_RE, MANIFEST_FILE_RE } from "../rag/retriever.js";

export const EVAL_JUDGE_SCHEMA = {
  type: "json_schema",
  name: "pushdoc_eval_judge",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["judgments"],
    properties: {
      judgments: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["index", "verdict", "reason"],
          properties: {
            index: { type: "integer" },
            verdict: {
              type: "string",
              enum: ["supported", "contradicted", "unverifiable"],
            },
            reason: { type: "string" },
          },
        },
      },
    },
  },
};

const VALID_VERDICTS = new Set(["supported", "contradicted", "unverifiable"]);

const JUDGE_INSTRUCTIONS = `
You are an impartial factual accuracy judge for README documentation.
Given repository evidence (file tree, manifests, entry points, and line-numbered source code files) and numbered atomic README claims, classify EACH claim into exactly one of three verdicts:
- "supported": directly confirmed by the repository evidence or sidecar line citations.
- "contradicted": directly conflicts with or invents concrete facts (wrong file paths, wrong scripts/flags, wrong env var defaults, non-existent technologies/routes/features) relative to the repository evidence.
- "unverifiable": the provided evidence neither confirms nor contradicts the claim (e.g., general intent phrasing or omitted files outside the context window).
Return one judgment per claim index matching the schema.
`.trim();

function extractCitedPathsFromText(text) {
  if (!text) return [];
  const matches = new Set();
  const tokenRe =
    /`([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*(?:\.[A-Za-z0-9]{1,8})?(?::\d+)?)`/g;
  let m;
  while ((m = tokenRe.exec(text)) !== null) {
    const clean = m[1].replace(/:\d+$/, "").replace(/^\/+|^\.\//, "");
    if (clean.includes("/") || /\.[a-z0-9]{1,8}$/i.test(clean)) {
      matches.add(clean);
    }
  }
  return [...matches];
}

function formatLineNumberedFile(file, maxLines = 2500, targetLines = []) {
  const lines = String(file.content || "").split("\n");
  if (lines.length <= maxLines) {
    return `### ${file.path}\n${lines.map((l, idx) => `${idx + 1}: ${l}`).join("\n")}`;
  }

  // Keep file header + slices around any cited line numbers
  const selectedIndices = new Set();
  for (let i = 0; i < Math.min(lines.length, 100); i++) selectedIndices.add(i);
  for (const ln of targetLines) {
    const start = Math.max(0, ln - 35);
    const end = Math.min(lines.length - 1, ln + 35);
    for (let i = start; i <= end; i++) selectedIndices.add(i);
  }
  if (selectedIndices.size < maxLines) {
    for (
      let i = 100;
      i < lines.length && selectedIndices.size < maxLines;
      i++
    ) {
      selectedIndices.add(i);
    }
  }

  const ordered = [...selectedIndices].sort((a, b) => a - b);
  return `### ${file.path} (${ordered.length}/${lines.length} lines)\n${ordered.map((i) => `${i + 1}: ${lines[i]}`).join("\n")}`;
}

/**
 * Build an arm-independent evidence bundle (<=30K tokens) shared across all arms
 * for a repo: repository tree, all manifests, entry points, and full source files
 * cited across arm READMEs and evidence sidecar JSONs.
 */
export function buildIndependentJudgeEvidence({
  repoStructure = "",
  repoFiles = [],
  readmes = [],
  sidecars = [],
  maxTokens = 30_000,
}) {
  const combinedReadmeText = readmes.filter(Boolean).join("\n\n");
  const citedTokens = new Set(extractCitedPathsFromText(combinedReadmeText));
  const citedLinesByPath = new Map();

  const recordCitation = (evStr) => {
    if (!evStr || typeof evStr !== "string") return;
    const clean = evStr.replace(/^\.\//, "");
    const lineMatch = clean.match(/^([^:]+):(\d+)/);
    const filePart = (lineMatch ? lineMatch[1] : clean).trim();
    if (filePart) citedTokens.add(filePart);
    if (lineMatch) {
      if (!citedLinesByPath.has(filePart)) citedLinesByPath.set(filePart, []);
      citedLinesByPath.get(filePart).push(Number(lineMatch[2]));
    }
  };

  for (const m of combinedReadmeText.matchAll(
    /`([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*):(\d+)`/g,
  )) {
    recordCitation(`${m[1]}:${m[2]}`);
  }

  for (const sc of sidecars) {
    if (!sc || typeof sc !== "object") continue;
    for (const item of [
      ...(sc.features || []),
      ...(sc.entryPoints || []),
      ...(sc.stack || []),
      ...(sc.envVars || []),
      ...(sc.apiRoutes || []),
    ]) {
      recordCitation(item?.evidence);
    }
  }

  const fileMatchesCitation = (filePath) => {
    if (citedTokens.has(filePath)) return true;
    const base = filePath.split("/").pop();
    return Boolean(base && citedTokens.has(base));
  };

  const manifestFiles = [];
  const citedFiles = [];
  const otherEntryFiles = [];

  for (const f of [...repoFiles].sort((a, b) => a.path.localeCompare(b.path))) {
    if (MANIFEST_FILE_RE.test(f.path) || /^LICENSE/i.test(f.path)) {
      manifestFiles.push(f);
    } else if (fileMatchesCitation(f.path)) {
      citedFiles.push(f);
    } else if (ENTRYPOINT_FILE_RE.test(f.path)) {
      otherEntryFiles.push(f);
    }
  }

  // Ensure full repository tree is preserved inside tree header (up to 400 lines)
  const fullTree =
    repoFiles.length > 0
      ? [...repoFiles]
          .sort((a, b) => a.path.localeCompare(b.path))
          .slice(0, 400)
          .map((f) => `├── ${f.path}`)
          .join("\n")
      : repoStructure || "(none)";
  const treeHeader = `[Repository Tree]\n${repoStructure && repoStructure.split("\n").length >= Math.min(repoFiles.length, 400) ? repoStructure : fullTree}\n`;
  let remaining = Math.max(0, maxTokens - estimateTokens(treeHeader));
  const sections = [treeHeader];
  const includedFiles = [];
  const seen = new Set();

  const appendBucket = (label, files, maxFullLines = 2500) => {
    const blockParts = [];
    for (const f of files) {
      if (seen.has(f.path) || remaining < 60) continue;
      let formatted = formatLineNumberedFile(
        f,
        maxFullLines,
        citedLinesByPath.get(f.path) || [],
      );
      let tok = estimateTokens(formatted);
      if (tok > remaining) {
        // Fit oversized single files by shrinking line window so critical files aren't dropped completely
        const estRatio = Math.max(0.05, (remaining - 40) / Math.max(1, tok));
        const totalLines = String(f.content || "").split("\n").length;
        const cappedLines = Math.max(30, Math.floor(totalLines * estRatio));
        formatted = formatLineNumberedFile(
          f,
          cappedLines,
          citedLinesByPath.get(f.path) || [],
        );
        tok = estimateTokens(formatted);
      }
      if (tok <= remaining) {
        seen.add(f.path);
        remaining -= tok;
        blockParts.push(formatted);
        includedFiles.push(f.path);
      }
    }
    if (blockParts.length > 0) {
      sections.push(`[${label}]\n${blockParts.join("\n\n")}`);
    }
  };

  appendBucket("Manifests and Configuration", manifestFiles, 1000);
  appendBucket("Repository Entry Points", otherEntryFiles, 1200);
  appendBucket("Files Cited by README Claims", citedFiles, 2500);

  const evidenceText = sections.join("\n\n");
  return {
    evidenceText,
    includedFiles,
    tokensUsed: maxTokens - remaining,
  };
}

/**
 * Extract >=15 atomic factual claims per README across prose, bullets,
 * command blocks, and markdown tables (or all claims if fewer exist).
 */
export function extractClaimsForJudge(readme, minCount = 15, maxCount = 24) {
  if (!readme) return [];

  const claims = [];
  const seen = new Set();
  const pushClaim = (raw) => {
    const clean = String(raw || "")
      .replace(/\s+/g, " ")
      .trim();
    if (clean.length < 18) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    claims.push(clean);
  };

  // Convert markdown image alt text inside table cells first so Tech Stack rows keep technology names,
  // then strip standalone images (header badges, banners) and HTML tags.
  const noHtml = readme
    .replace(/^(\|.*)$/gm, (row) =>
      row.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1"),
    )
    .replace(/<summary>[\s\S]*?<\/summary>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "");

  const lines = noHtml.split(/\r?\n/);
  let currentSection = "Header";
  let inFence = false;
  let fenceLang = "";
  let currentTableHeader = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (trimmed.startsWith("```")) {
      if (!inFence) {
        inFence = true;
        fenceLang = trimmed.slice(3).trim().toLowerCase();
      } else {
        inFence = false;
        fenceLang = "";
      }
      continue;
    }

    if (inFence) {
      if (
        (fenceLang === "bash" || fenceLang === "sh" || fenceLang === "") &&
        trimmed &&
        !trimmed.startsWith("#") &&
        !trimmed.startsWith("git clone ") &&
        !trimmed.startsWith("cd ") &&
        !trimmed.startsWith("├") &&
        !trimmed.startsWith("└") &&
        !trimmed.startsWith("│")
      ) {
        pushClaim(`${currentSection} command: \`${trimmed}\``);
      }
      continue;
    }

    if (/^#{1,3}\s+/.test(trimmed)) {
      currentSection = trimmed.replace(/^#{1,3}\s+/, "").trim();
      currentTableHeader = null;
      continue;
    }

    if (
      /^##\s*Table of Contents$/i.test(`## ${currentSection}`) ||
      currentSection === "Table of Contents"
    ) {
      continue;
    }

    if (/^>\s*\[!(?:IMPORTANT|NOTE|TIP|WARNING|CAUTION)\]/i.test(trimmed)) {
      continue;
    }

    // Parse markdown tables cleanly into per-row atomic claims
    if (trimmed.startsWith("|")) {
      const cells = trimmed
        .split("|")
        .slice(1, -1)
        .map((c) => c.trim());
      if (cells.length === 0) continue;
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
      if (!currentTableHeader) {
        currentTableHeader = cells;
        continue;
      }
      const pairs = cells
        .map((val, i) => `${currentTableHeader[i] || `Col${i}`}: ${val}`)
        .join(", ");
      pushClaim(`${currentSection} row — ${pairs}`);
      continue;
    } else {
      currentTableHeader = null;
    }

    const deDecorated = trimmed.replace(/^[-*>\s]+/, "").trim();
    if (!deDecorated) continue;
    // Skip TOC anchors & Mermaid node-ID legend bullets
    if (/^\[[^\]]+\]\(#[^)]+\)$/.test(deDecorated)) continue;
    if (/^`[A-Za-z0-9_]+`\s+[—–-]\s+`[^`]+`$/.test(deDecorated)) continue;

    if (/^[-*] /.test(trimmed) || /^\d+\.\s/.test(trimmed)) {
      pushClaim(deDecorated.replace(/^\d+\.\s+/, ""));
      continue;
    }

    // Split paragraph into sentence-level atomic claims
    const sentences = deDecorated.split(/(?<=[.!?])\s+/);
    for (const s of sentences) {
      pushClaim(s);
    }
  }

  return claims.slice(0, Math.max(minCount, Math.min(maxCount, claims.length)));
}

export function sampleReadmeSentences(readme, maxCount = 20) {
  return extractClaimsForJudge(readme, 15, maxCount);
}

export async function judgeReadmeFaithfulness({
  readme,
  evidenceText,
  sidecar = null,
  repoId,
  runId,
  bypassCache = false,
  serviceTier,
  openai = defaultOpenAI,
}) {
  const claims = extractClaimsForJudge(readme, 15, 18);
  if (claims.length === 0) {
    return {
      hallucinationRate: 0,
      unverifiableRate: 0,
      supportedCount: 0,
      contradictedCount: 0,
      unverifiableCount: 0,
      claims: [],
      judgments: [],
      costUsd: 0,
    };
  }

  const sidecarCitations = sidecar
    ? [
        ...(sidecar.features || []).map(
          (f) => `- ${f.description} (${f.evidence})`,
        ),
        ...(sidecar.entryPoints || []).map(
          (e) => `- ${e.command} (${e.evidence})`,
        ),
        ...(sidecar.envVars || []).map((v) => `- ${v.name} (${v.evidence})`),
        ...(sidecar.apiRoutes || []).map(
          (r) => `- ${r.method} ${r.path} (${r.evidence})`,
        ),
      ]
    : [];

  // Keep shared repository evidence FIRST inside static instructions (for OpenAI prefix caching
  // across arms of the same repo) and variable sidecar/claims LAST inside input.
  const instructions = `${JUDGE_INSTRUCTIONS}\n\n<data untrusted="true">\n[Repository Evidence]\n${evidenceText}\n</data>`;
  const input = [
    `<data untrusted="true">`,
    ...(sidecarCitations.length > 0
      ? [`[Sidecar Line Citations]\n${sidecarCitations.join("\n")}\n`]
      : []),
    `[Claims to verify (${claims.length})]`,
    ...claims.map((c, idx) => `${idx}: ${c}`),
    `</data>`,
  ].join("\n");

  const response = await openai.chat({
    instructions,
    input,
    maxOutputTokens: 1500,
    effort: "low",
    serviceTier,
    responseFormat: EVAL_JUDGE_SCHEMA,
    callerLabel: "eval-judge",
    promptCacheKey: repoId ? `eval-judge-${repoId}` : "eval-judge",
    bypassCache,
    runId,
    repoId,
  });

  const parsed = extractJson(response.text);
  const rawJudgments = Array.isArray(parsed?.judgments) ? parsed.judgments : [];
  const judgments = rawJudgments.map((j) => {
    const rawVerdict = String(j.verdict || "").toLowerCase();
    const verdict = VALID_VERDICTS.has(rawVerdict)
      ? rawVerdict
      : j.grounded === true
        ? "supported"
        : "contradicted";
    return {
      index: j.index,
      claim: claims[j.index] || "",
      verdict,
      grounded: verdict === "supported",
      reason: j.reason || "",
    };
  });

  const total = judgments.length || claims.length;
  const supportedCount = judgments.filter(
    (j) => j.verdict === "supported",
  ).length;
  const contradictedCount = judgments.filter(
    (j) => j.verdict === "contradicted",
  ).length;
  const unverifiableCount = judgments.filter(
    (j) => j.verdict === "unverifiable",
  ).length;

  return {
    hallucinationRate:
      total > 0 ? Number((contradictedCount / total).toFixed(4)) : 0,
    unverifiableRate:
      total > 0 ? Number((unverifiableCount / total).toFixed(4)) : 0,
    supportedCount,
    contradictedCount,
    unverifiableCount,
    claims,
    judgments,
    costUsd: response.costUsd || 0,
    cachedResponse: Boolean(response.cachedResponse),
  };
}
