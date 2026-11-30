import { UnrecoverableError } from "bullmq";
import {
  buildDeterministicFallbackFactSheet,
  extractFactSheet,
  FactSheetExtractionError,
} from "./fact.sheet.js";
import {
  assembleDraft,
  buildEvidenceSidecar,
  mergeProseSlots,
  renderDeterministicOnlyReadme,
} from "./renderer.js";
import { fillProseSlots } from "./prose.slots.js";
import { patchReadmeWithRag } from "./patcher.js";
import { stripRemainingItemFailures, verifyAndRepair } from "./repairer.js";
import { runVerificationGates } from "./gates.js";
import { sanitizeOutput, assertNoSecretsInOutput } from "./output.sanitizer.js";
import { openaiClient as defaultOpenAI } from "./openai.client.js";
import { ragLog as log } from "../utils/logger.js";

const MAX_CALLS_BY_MODE = {
  full: 3, // fact-sheet + prose-slots + <=1 repair
  patch: 2, // patch-mode + <=1 repair
};

const PLACEHOLDER_README_PATTERNS = [
  /TODO:/i,
  /\[insert/i,
  /<your/i,
  /getting started with create react app/i,
];

/**
 * Zero-cost deterministic triage between full and patch mode for RAG runs,
 * keeping the fixed call graph strictly at full<=3 and patch<=2 calls.
 */
export function selectRagMode(existingReadme) {
  if (!existingReadme || !existingReadme.trim()) {
    return {
      mode: "full",
      reason: "No existing README — generating from scratch",
    };
  }

  const trimmed = existingReadme.trim();
  const h2Count = (trimmed.match(/^## /gm) || []).length;
  const hasPlaceholder = PLACEHOLDER_README_PATTERNS.some((re) =>
    re.test(trimmed),
  );

  if (trimmed.length < 250 || h2Count < 3 || hasPlaceholder) {
    return {
      mode: "full",
      reason: "Existing README is minimal or contains placeholder text",
    };
  }

  return {
    mode: "patch",
    reason:
      "Existing README has structured sections — applying targeted RAG patch",
  };
}

/**
 * Execute the bounded RAG README generation pipeline:
 *   Full  = fact-sheet (1) -> deterministic render -> prose-slots (2) -> gates -> <=1 repair (3)
 *   Patch = patch-mode (1) -> gates -> <=1 repair (2)
 */
export async function runRagPipeline({
  mode,
  ragContext,
  existingReadme = "",
  repoTreePaths = [],
  runId = `rag-${Date.now()}`,
  showcase = false,
  serviceTier,
  bypassCache = false,
  openai = defaultOpenAI,
}) {
  if (mode !== "full" && mode !== "patch") {
    throw new UnrecoverableError(`Unsupported RAG generation mode: "${mode}"`);
  }

  let callCount = 0;
  const maxCalls = MAX_CALLS_BY_MODE[mode];
  const nextCall = () => {
    callCount += 1;
    if (callCount > maxCalls) {
      throw new UnrecoverableError(
        `Per-job LLM call limit exceeded (${callCount} > ${maxCalls}) in ${mode} mode`,
      );
    }
  };

  let totalCostUsd = 0;

  if (mode === "patch") {
    nextCall();
    const patchRes = await patchReadmeWithRag({
      ragContext,
      existingReadme,
      runId,
      effort: showcase ? "medium" : "low",
      serviceTier,
      bypassCache,
      openai,
    });
    totalCostUsd += patchRes.costUsd || 0;

    if (patchRes.skipped) {
      return {
        skipped: true,
        mode: "patch",
        reason: patchRes.reason,
        callsMade: callCount,
        totalCostUsd,
      };
    }

    const sanitized = sanitizeOutput(patchRes.readme);
    assertNoSecretsInOutput(sanitized);

    const verified = await verifyAndRepair({
      readme: sanitized,
      gateContext: {
        repoTreePaths,
        repoStructure: ragContext.repoStructure,
        ragContext,
        factSheet: null,
        existingReadme,
      },
      runId,
      repoId: ragContext.repoId,
      serviceTier,
      bypassCache,
      openai,
      onBeforeRepairCall: nextCall,
    });
    totalCostUsd += verified.costUsd || 0;

    const finalReadme = sanitizeOutput(verified.readme);
    assertNoSecretsInOutput(finalReadme);

    return {
      skipped: false,
      mode: "patch",
      readme: finalReadme,
      repaired: verified.repaired,
      gateReport: verified.report,
      callsMade: callCount,
      totalCostUsd,
    };
  }

  // Full mode: Call 1 (fact sheet) -> optional 1 compact retry (counts as repair slot) ->
  // deterministic fallback if retry also fails, never throwing out of the worker.
  let factSheet = null;
  let repairConsumed = false;
  let degradedToDeterministic = false;

  nextCall();
  try {
    const factRes = await extractFactSheet(ragContext, {
      openai,
      runId,
      effort: "low",
      serviceTier,
      bypassCache,
      compact: false,
    });
    factSheet = factRes.factSheet;
    totalCostUsd += factRes.costUsd || 0;
  } catch (err) {
    if (!(err instanceof FactSheetExtractionError)) {
      throw err;
    }
    totalCostUsd += err.costUsd || 0;
    repairConsumed = true;
    log.warn(
      "Retrying fact-sheet with tighter compact bounds (consumes repair slot)",
      {
        repoId: ragContext.repoId,
        kind: err.kind,
        incompleteReason: err.incompleteReason,
      },
    );

    nextCall();
    try {
      const retryRes = await extractFactSheet(ragContext, {
        openai,
        runId,
        effort: "low",
        serviceTier,
        bypassCache,
        compact: true,
      });
      factSheet = retryRes.factSheet;
      totalCostUsd += retryRes.costUsd || 0;
    } catch (retryErr) {
      if (!(retryErr instanceof FactSheetExtractionError)) {
        throw retryErr;
      }
      totalCostUsd += retryErr.costUsd || 0;
      degradedToDeterministic = true;
      log.warn(
        "Fact-sheet retry failed — degrading to deterministic-only README",
        {
          repoId: ragContext.repoId,
          kind: retryErr.kind,
        },
      );
    }
  }

  const buildDeterministicFallbackResult = () => {
    const fallbackFactSheet = buildDeterministicFallbackFactSheet(ragContext);
    const sidecar = buildEvidenceSidecar({
      repoName: ragContext.repoName,
      arm: "rag",
      factSheet: fallbackFactSheet,
    });
    let detReadme = sanitizeOutput(
      renderDeterministicOnlyReadme({
        factSheet: fallbackFactSheet,
        repoOwner: ragContext.repoOwner,
        repoName: ragContext.repoName,
        repoStructure: ragContext.repoStructure,
        symbolEdges: ragContext.symbolEdges,
        repoTreePaths,
        manifestFiles: ragContext.manifestFiles || {},
      }),
    );
    const gateCtx = {
      repoTreePaths,
      repoStructure: ragContext.repoStructure,
      ragContext,
      factSheet: fallbackFactSheet,
      evidenceSidecar: sidecar,
      existingReadme,
      disallowInlineLineRefs: true,
    };
    let gateReport = runVerificationGates(detReadme, gateCtx);
    if (!gateReport.passed && !gateReport.structuralFailed) {
      detReadme = sanitizeOutput(
        stripRemainingItemFailures(detReadme, gateReport.failedGates),
      );
      gateReport = runVerificationGates(detReadme, gateCtx);
    }
    assertNoSecretsInOutput(detReadme);
    return {
      skipped: false,
      degraded: true,
      mode: "full",
      readme: detReadme,
      factSheet: fallbackFactSheet,
      evidenceSidecar: sidecar,
      repaired: false,
      gateReport,
      callsMade: callCount,
      totalCostUsd,
    };
  };

  if (degradedToDeterministic) {
    return buildDeterministicFallbackResult();
  }

  const sidecarManifests = ragContext.manifestFiles || {};
  const { draft, slots } = assembleDraft({
    factSheet,
    repoOwner: ragContext.repoOwner,
    repoName: ragContext.repoName,
    repoStructure: ragContext.repoStructure,
    symbolEdges: ragContext.symbolEdges,
    repoTreePaths,
    manifestFiles: sidecarManifests,
  });

  nextCall();
  const { prose, costUsd: proseCost } = await fillProseSlots({
    factSheet,
    slots,
    repoId: ragContext.repoId,
    repoOwner: ragContext.repoOwner,
    repoName: ragContext.repoName,
    runId,
    effort: showcase ? "medium" : "low",
    serviceTier,
    bypassCache,
    openai,
  });
  totalCostUsd += proseCost || 0;

  const candidate = sanitizeOutput(mergeProseSlots(draft, prose, factSheet));
  assertNoSecretsInOutput(candidate);
  const evidenceSidecar = buildEvidenceSidecar({
    repoName: ragContext.repoName,
    arm: "rag",
    factSheet,
  });

  let verified;
  try {
    verified = await verifyAndRepair({
      readme: candidate,
      gateContext: {
        repoTreePaths,
        repoStructure: ragContext.repoStructure,
        ragContext,
        factSheet,
        evidenceSidecar,
        existingReadme,
        disallowInlineLineRefs: true,
      },
      runId,
      repoId: ragContext.repoId,
      serviceTier,
      bypassCache,
      allowRepair: !repairConsumed,
      openai,
      onBeforeRepairCall: nextCall,
    });
    totalCostUsd += verified.costUsd || 0;
  } catch (verifyErr) {
    if (
      verifyErr?.message &&
      /README failed verification|Structural README gate failed/i.test(
        verifyErr.message,
      )
    ) {
      log.warn(
        "Post-repair verification failed — degrading to deterministic-only README",
        {
          repoId: ragContext.repoId,
          detail: verifyErr.message,
        },
      );
      return buildDeterministicFallbackResult();
    }
    throw verifyErr;
  }

  const finalReadme = sanitizeOutput(verified.readme);
  assertNoSecretsInOutput(finalReadme);
  const finalSidecar = verified.evidenceSidecar || evidenceSidecar;

  return {
    skipped: false,
    degraded: false,
    mode: "full",
    readme: finalReadme,
    factSheet,
    evidenceSidecar: finalSidecar,
    repaired: verified.repaired,
    gateReport: verified.report,
    callsMade: callCount,
    totalCostUsd,
  };
}
