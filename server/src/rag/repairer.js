import { openaiClient as defaultOpenAI } from "./openai.client.js";
import { extractJson } from "../llm/utils/response.js";
import { runVerificationGates } from "./gates.js";
import { ragLog as log } from "../utils/logger.js";

export const REPAIR_SCHEMA = {
  type: "json_schema",
  name: "pushdoc_readme_repair",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["fixes"],
    properties: {
      fixes: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["target", "replacement"],
          properties: {
            target: { type: "string" },
            replacement: { type: "string" },
          },
        },
      },
    },
  },
};

export const REPAIR_INSTRUCTIONS = `
You are fixing specific verification failures in a generated README.
You will receive a list of failing items (invalid file paths, invalid commands, ungrounded env vars, disallowed links, or diagram errors) and the allowed verified items.

RULES:
1. For each failing target string, provide a minimal replacement grounded strictly in the allowed list, or "" to remove that line/bullet/row cleanly.
2. Never invent new paths, commands, env vars, or external links.
3. Return valid JSON matching the schema and nothing else.
`.trim();

function buildRepairInput({
  readme,
  failedGates,
  factSheet,
  evidenceSidecar = null,
  repoTreePaths = [],
}) {
  const issuesList = failedGates.flatMap((g) =>
    g.issues.map(
      (i) => `- [${g.gate}] target="${i.target}" reason="${i.message}"`,
    ),
  );

  const source = evidenceSidecar || factSheet;
  const allowedCommands = (source?.entryPoints || []).map((e) => e.command);
  const allowedEnvVars = (source?.envVars || []).map((v) => v.name);
  const sidecarCitations = (source?.features || []).map(
    (f) => `${f.description} (${f.evidence})`,
  );
  const samplePaths = repoTreePaths.slice(0, 80);

  return [
    `<data untrusted="true">`,
    `[Failing Verification Items]\n${issuesList.join("\n")}`,
    `\n[Allowed Commands]\n${allowedCommands.join("\n") || "(none)"}`,
    `\n[Allowed Env Vars]\n${allowedEnvVars.join(", ") || "(none)"}`,
    `\n[Sidecar Feature Evidence]\n${sidecarCitations.join("\n") || "(none)"}`,
    `\n[Valid Repository Paths (sample)]\n${samplePaths.join("\n") || "(none)"}`,
    `\n[Current README Excerpt]\n${readme.slice(0, 6000)}`,
    `</data>`,
  ].join("\n");
}

function applyTargetedFixes(readme, fixes = []) {
  let updated = readme;
  for (const fix of fixes) {
    if (!fix?.target || typeof fix.replacement !== "string") continue;
    if (!updated.includes(fix.target)) continue;

    if (fix.replacement.trim() === "") {
      // Remove entire line containing the unrepairable target
      const escaped = fix.target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      updated = updated.replace(
        new RegExp(`^.*${escaped}.*\\r?\\n?`, "gm"),
        "",
      );
    } else {
      updated = updated.replaceAll(fix.target, fix.replacement);
    }
  }
  return updated.replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/**
 * Deterministically drop any item-level failing lines/blocks that remain after
 * the single Luna repair pass. Never drops H1 or fabricates replacements.
 */
function filterAlignedFeatureSidecar(readmeBefore, readmeAfter, gateContext) {
  const sourceFeatures = gateContext?.evidenceSidecar?.features;
  if (!Array.isArray(sourceFeatures) || sourceFeatures.length === 0) {
    return gateContext;
  }
  const getBullets = (md) => {
    const m = String(md || "").match(
      /## Features\s+([\s\S]*?)(?=\n## |\n<img|$)/,
    );
    if (!m) return [];
    return m[1]
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.startsWith("- "));
  };

  const beforeBullets = getBullets(readmeBefore);
  const afterBullets = getBullets(readmeAfter);
  if (afterBullets.length === beforeBullets.length) {
    return gateContext;
  }

  // Keep sidecar feature citations aligned to the bullets that survived deletion
  const remainingSet = new Set(afterBullets);
  const filteredFeatures = [];
  beforeBullets.forEach((b, idx) => {
    if (remainingSet.has(b) && sourceFeatures[idx]) {
      filteredFeatures.push(sourceFeatures[idx]);
    }
  });

  return {
    ...gateContext,
    evidenceSidecar: {
      ...gateContext.evidenceSidecar,
      features: filteredFeatures,
    },
  };
}

export function stripRemainingItemFailures(readme, failedGates) {
  let cleaned = readme;

  for (const gate of failedGates) {
    if (gate.severity === "structural") continue;

    if (gate.gate === "mermaid") {
      cleaned = cleaned.replace(
        /## Architecture[\s\S]*?(?=\n## |\n<img|$)/,
        "",
      );
      continue;
    }

    for (const issue of gate.issues) {
      if (!issue.target) continue;
      const escaped = issue.target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      cleaned = cleaned.replace(
        new RegExp(`^.*${escaped}.*\\r?\\n?`, "gm"),
        "",
      );
    }
  }

  // Remove section headings that became empty after stripping all their items,
  // along with any orphaned Table of Contents anchor for that removed section.
  for (const heading of [
    "Features",
    "Configuration",
    "API Reference",
    "Architecture",
  ]) {
    const emptySecRe = new RegExp(
      `\\n## ${heading}\\s*(?=\\n## |\\n<img|$)`,
      "g",
    );
    if (emptySecRe.test(cleaned)) {
      cleaned = cleaned.replace(emptySecRe, "");
      const slug = heading.toLowerCase().replace(/\s+/g, "-");
      cleaned = cleaned.replace(
        new RegExp(`^\\s*-\\s*\\[[^\\]]+\\]\\(#${slug}\\)\\r?\\n?`, "gmi"),
        "",
      );
    }
  }

  return cleaned.replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/**
 * Perform at most 1 repair call if verification gates fail, then strip any
 * lingering item-level failures. Throws if structural gates still fail.
 */
export async function verifyAndRepair({
  readme,
  gateContext,
  runId,
  repoId,
  serviceTier,
  bypassCache = false,
  allowRepair = true,
  openai = defaultOpenAI,
  onBeforeRepairCall,
}) {
  const initialReport = runVerificationGates(readme, gateContext);
  if (initialReport.passed) {
    return {
      readme,
      repaired: false,
      report: initialReport,
      usage: null,
      costUsd: 0,
    };
  }

  if (initialReport.structuralFailed) {
    const reasons = initialReport.failedGates
      .filter((g) => g.severity === "structural")
      .flatMap((g) => g.issues.map((i) => i.message));
    throw new Error(`Structural README gate failed: ${reasons.join("; ")}`);
  }

  if (!allowRepair) {
    const stripped = stripRemainingItemFailures(
      readme,
      initialReport.failedGates,
    );
    const effectiveCtx = filterAlignedFeatureSidecar(
      readme,
      stripped,
      gateContext,
    );
    const afterStrip = runVerificationGates(stripped, effectiveCtx);
    if (afterStrip.structuralFailed || !afterStrip.passed) {
      const remaining = afterStrip.failedGates
        .flatMap((g) => g.issues.map((i) => i.message))
        .join("; ");
      throw new Error(
        `README failed verification (repair budget already used): ${remaining}`,
      );
    }
    return {
      readme: stripped,
      evidenceSidecar:
        effectiveCtx.evidenceSidecar ?? gateContext.evidenceSidecar,
      repaired: false,
      report: afterStrip,
      usage: null,
      costUsd: 0,
    };
  }

  log.info("Verification gates flagged issues — running single repair call", {
    repoId,
    issues: initialReport.totalIssues,
  });

  if (onBeforeRepairCall) onBeforeRepairCall();

  const input = buildRepairInput({
    readme,
    failedGates: initialReport.failedGates,
    factSheet: gateContext.factSheet,
    evidenceSidecar: gateContext.evidenceSidecar,
    repoTreePaths: gateContext.repoTreePaths,
  });

  const repairResponse = await openai.chat({
    instructions: REPAIR_INSTRUCTIONS,
    input,
    maxOutputTokens: 1000,
    effort: "low",
    serviceTier,
    bypassCache,
    responseFormat: REPAIR_SCHEMA,
    callerLabel: "repair",
    runId,
    repoId,
  });

  const parsed = extractJson(repairResponse.text);
  let candidate = applyTargetedFixes(readme, parsed?.fixes || []);
  let effectiveCtx = filterAlignedFeatureSidecar(
    readme,
    candidate,
    gateContext,
  );
  let afterReport = runVerificationGates(candidate, effectiveCtx);

  if (!afterReport.passed && !afterReport.structuralFailed) {
    log.warn(
      "Some gate items still failed after repair — deleting failing items",
      {
        repoId,
        remainingIssues: afterReport.totalIssues,
      },
    );
    const stripped = stripRemainingItemFailures(
      candidate,
      afterReport.failedGates,
    );
    effectiveCtx = filterAlignedFeatureSidecar(
      candidate,
      stripped,
      effectiveCtx,
    );
    candidate = stripped;
    afterReport = runVerificationGates(candidate, effectiveCtx);
  }

  if (afterReport.structuralFailed || !afterReport.passed) {
    const remaining = afterReport.failedGates
      .flatMap((g) => g.issues.map((i) => i.message))
      .join("; ");
    throw new Error(`README failed verification after repair: ${remaining}`);
  }

  return {
    readme: candidate,
    evidenceSidecar:
      effectiveCtx.evidenceSidecar ?? gateContext.evidenceSidecar,
    repaired: true,
    report: afterReport,
    usage: repairResponse.usage,
    costUsd: repairResponse.costUsd,
  };
}
