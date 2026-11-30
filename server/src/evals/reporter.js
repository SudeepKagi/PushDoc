function avg(nums) {
  if (!nums.length) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function sum(nums) {
  return nums.reduce((a, b) => a + b, 0);
}

function formatRateMeanRange(rates) {
  if (!rates.length) return "N/A";
  const pct = (v) => (v * 100).toFixed(1);
  const mean = pct(avg(rates));
  const min = pct(Math.min(...rates));
  const max = pct(Math.max(...rates));
  return rates.length > 1 ? `${mean}% (${min}%–${max}%)` : `${mean}%`;
}

function summarizeGroup(entries) {
  if (!entries.length) {
    return {
      count: 0,
      reposWithInvalidPaths: 0,
      reposWithInvalidCmds: 0,
      reposWithBadEnv: 0,
      reposWithQualityIssues: 0,
      reposWithRubricIssues: 0,
      avgHallucinationStr: "N/A",
      avgUnverifiableStr: "N/A",
      avgTokens: 0,
      totalClaimsJudged: 0,
      totalContradicted: 0,
      totalUnverifiable: 0,
      totalCostUsd: 0,
      costPerReadmeUsd: 0,
      passedVerificationCount: 0,
      passedRubricCount: 0,
      passedTemplateChecksCount: 0,
      passedAllGatesCount: 0,
    };
  }

  const judgeRates = entries
    .map((e) => e.metrics.hallucinationRate)
    .filter((v) => typeof v === "number");
  const unverifiableRates = entries
    .map((e) => e.metrics.unverifiableRate)
    .filter((v) => typeof v === "number");
  const totalCostUsd = sum(entries.map((e) => e.costUsd || 0));

  return {
    count: entries.length,
    reposWithInvalidPaths: entries.filter((e) => e.metrics.invalidPaths > 0)
      .length,
    reposWithInvalidCmds: entries.filter((e) => e.metrics.invalidCommands > 0)
      .length,
    reposWithBadEnv: entries.filter((e) => e.metrics.ungroundedEnvVars > 0)
      .length,
    reposWithQualityIssues: entries.filter(
      (e) => (e.metrics.qualityIssues || 0) > 0,
    ).length,
    reposWithRubricIssues: entries.filter(
      (e) => (e.metrics.rubricIssues || 0) > 0 || e.passedRubric === false,
    ).length,
    avgHallucinationStr: formatRateMeanRange(judgeRates),
    avgUnverifiableStr: formatRateMeanRange(unverifiableRates),
    avgTokens: Math.round(avg(entries.map((e) => e.metrics.readmeTokens))),
    totalClaimsJudged: sum(entries.map((e) => e.metrics.claimsCount || 0)),
    totalContradicted: sum(
      entries.map((e) => e.metrics.contradictedCount || 0),
    ),
    totalUnverifiable: sum(
      entries.map((e) => e.metrics.unverifiableCount || 0),
    ),
    distinctReposCount: new Set(entries.map((e) => e.repoId)).size,
    totalCostUsd,
    costPerReadmeUsd: entries.length > 0 ? totalCostUsd / entries.length : 0,
    passedVerificationCount: entries.filter(
      (e) => e.passedVerificationGates ?? e.passedAllGates,
    ).length,
    passedRubricCount: entries.filter(
      (e) =>
        e.passedRubric ??
        ((e.metrics.rubricIssues || 0) === 0 && e.passedAllGates),
    ).length,
    passedTemplateChecksCount: entries.filter(
      (e) => e.passedTemplateChecks ?? (e.metrics.qualityIssues || 0) === 0,
    ).length,
    passedAllGatesCount: entries.filter((e) => e.passedAllGates).length,
  };
}

function aggregateRepoArmRuns(results) {
  const groups = new Map();
  for (const r of results) {
    const key = `${r.repoId}::${r.mode}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }

  const rows = [];
  for (const items of groups.values()) {
    const first = items[0];
    const gatesPassCount = items.filter(
      (i) => i.passedVerificationGates ?? i.passedAllGates,
    ).length;
    const rubricPassCount = items.filter(
      (i) =>
        i.passedRubric ??
        ((i.metrics.rubricIssues || 0) === 0 && i.passedAllGates),
    ).length;
    const templatePassCount = items.filter(
      (i) => i.passedTemplateChecks ?? (i.metrics.qualityIssues || 0) === 0,
    ).length;
    const hallRates = items
      .map((i) => i.metrics.hallucinationRate)
      .filter((v) => typeof v === "number");
    const unvRates = items
      .map((i) => i.metrics.unverifiableRate)
      .filter((v) => typeof v === "number");
    const avgInvalidPaths = Math.round(
      avg(items.map((i) => i.metrics.invalidPaths)),
    );
    const avgInvalidCmds = Math.round(
      avg(items.map((i) => i.metrics.invalidCommands)),
    );
    const avgBadEnv = Math.round(
      avg(items.map((i) => i.metrics.ungroundedEnvVars)),
    );
    const avgQuality = Math.round(
      avg(items.map((i) => i.metrics.qualityIssues || 0)),
    );
    const totalClaims = sum(items.map((i) => i.metrics.claimsCount || 0));
    const avgTok = Math.round(avg(items.map((i) => i.metrics.readmeTokens)));
    const totalCost = sum(items.map((i) => i.costUsd || 0));
    const contribs = items.map((i) => i.retrieverContributions).filter(Boolean);
    const meanRet = (key) =>
      contribs.length > 0
        ? Math.round(avg(contribs.map((c) => c[key]?.chunks || 0)))
        : null;
    const retStr =
      contribs.length > 0
        ? `V:${meanRet("vector")} B:${meanRet("bm25")} E:${meanRet("exact")} G:${meanRet("graph")}`
        : "—";

    rows.push({
      repoId: first.repoId,
      repoName: first.repoName,
      size: first.size,
      mode: first.mode,
      contextBudget: first.contextBudget || null,
      reps: items.length,
      gatesLabel: `${gatesPassCount}/${items.length}`,
      rubricLabel: `${rubricPassCount}/${items.length}`,
      templateLabel: `${templatePassCount}/${items.length} (${avgQuality} iss)`,
      invalidPaths: avgInvalidPaths,
      invalidCmds: avgInvalidCmds,
      ungroundedEnv: avgBadEnv,
      qualityIssues: avgQuality,
      retrieverSummary: retStr,
      meanContradicted: hallRates.length > 0 ? avg(hallRates) : null,
      meanUnverifiable: unvRates.length > 0 ? avg(unvRates) : null,
      claimsJudged: totalClaims,
      hallucinationStr: formatRateMeanRange(hallRates),
      unverifiableStr: formatRateMeanRange(unvRates),
      tokens: avgTok,
      costPerReadmeUsd: items.length > 0 ? totalCost / items.length : 0,
      costUsd: totalCost,
    });
  }
  return rows;
}

export function computePairwiseWinTieLoss(
  results,
  armA,
  armB,
  tolerance = 1e-4,
) {
  const byRepoArm = new Map();
  for (const r of results) {
    if (r.mode !== armA && r.mode !== armB) continue;
    if (typeof r.metrics?.hallucinationRate !== "number") continue;
    const repoKey = r.repoId || r.repoName;
    if (!byRepoArm.has(repoKey)) byRepoArm.set(repoKey, {});
    const bucket = byRepoArm.get(repoKey);
    if (!bucket[r.mode]) bucket[r.mode] = [];
    bucket[r.mode].push(r.metrics.hallucinationRate);
  }

  let winsA = 0;
  let ties = 0;
  let lossesA = 0;
  const deltas = [];
  const perRepo = [];

  for (const [repoKey, bucket] of byRepoArm.entries()) {
    if (!bucket[armA]?.length || !bucket[armB]?.length) continue;
    const meanA = avg(bucket[armA]);
    const meanB = avg(bucket[armB]);
    const diff = meanA - meanB;
    deltas.push(diff);
    let outcome = "tie";
    if (Math.abs(diff) <= tolerance) {
      ties++;
    } else if (diff < 0) {
      winsA++;
      outcome = "win";
    } else {
      lossesA++;
      outcome = "loss";
    }
    perRepo.push({ repoId: repoKey, meanA, meanB, diff, outcome });
  }

  return {
    armA,
    armB,
    distinctRepos: perRepo.length,
    wins: winsA,
    ties,
    losses: lossesA,
    meanDelta: deltas.length > 0 ? avg(deltas) : null,
    perRepo,
  };
}

const ARM_LABELS = {
  "rag-vector": "RAG-Vector (20K)",
  "rag-vector-40k": "RAG-Vector (40K)",
  "rag-bm25": "RAG-BM25 (20K)",
  rag: "RAG v2",
  "render-legacy-ctx": "Render-Legacy-Ctx",
  legacy: "Legacy",
};

export function formatEvalMarkdownReport({
  results = [],
  repos = [],
  arms = null,
  reps = 1,
  noCache = false,
  spendSummary = null,
  dryRunEstimate = null,
  generatedAt = new Date().toISOString(),
}) {
  const defaultOrder = [
    "rag-vector",
    "rag-vector-40k",
    "rag-bm25",
    "rag",
    "render-legacy-ctx",
    "legacy",
  ];
  const presentArms =
    Array.isArray(arms) && arms.length > 0
      ? arms
      : defaultOrder.filter((arm) => results.some((r) => r.mode === arm));
  const armSummaries = Object.fromEntries(
    presentArms.map((arm) => [
      arm,
      summarizeGroup(results.filter((r) => r.mode === arm)),
    ]),
  );
  const distinctReposCount =
    repos.length || new Set(results.map((r) => r.repoId || r.repoName)).size;

  const lines = [
    `# PushDoc RAG v2 Evaluation Report`,
    ``,
    `Generated: ${generatedAt}`,
    `Config: ${distinctReposCount} distinct repos (n=${distinctReposCount}) · ${presentArms.length} arms · ${reps} rep(s)/arm · no-cache=${noCache ? "true" : "false"}`,
    ``,
  ];

  if (repos.length > 0) {
    lines.push(
      `## Evaluated Repositories (n=${repos.length} distinct repos)`,
      ``,
      `| Repo | Size | Project Type | Source | Commit SHA | Eligible Files | Total Tokens |`,
      `| --- | --- | --- | --- | --- | --- | --- |`,
    );
    for (const repo of repos) {
      const shaShort = repo.commitSha
        ? `\`${repo.commitSha.slice(0, 12)}\``
        : "`fixture`";
      const fileCount = repo.fileCount ?? repo.files?.length ?? 0;
      const tokenCount = repo.tokenCount ?? 0;
      const source = repo.source || repo.localPath || "inline-fixture";
      lines.push(
        `| ${repo.repoName} | ${repo.size} | ${repo.projectType || "unknown"} | ${source} | ${shaShort} | ${fileCount} | ${Number(tokenCount).toLocaleString("en-US")} |`,
      );
    }
    lines.push(``);
  }

  const aggregatedRows = aggregateRepoArmRuns(results);

  if (presentArms.length >= 2 && results.length > 0) {
    const pairs = [];
    for (let i = 0; i < presentArms.length; i++) {
      for (let j = i + 1; j < presentArms.length; j++) {
        const cmp = computePairwiseWinTieLoss(
          results,
          presentArms[i],
          presentArms[j],
        );
        if (cmp.distinctRepos > 0) pairs.push(cmp);
      }
    }
    if (pairs.length > 0) {
      lines.push(
        `## Pairwise Per-Repo Win / Tie / Loss (n=${distinctReposCount} distinct repos; lower contradicted rate wins)`,
        ``,
        `| Matchup (Arm A vs Arm B) | Distinct Repos | Wins (A) | Ties | Losses (A) | Per-Repo Mean Delta (A - B) |`,
        `| --- | --- | --- | --- | --- | --- |`,
      );
      for (const p of pairs) {
        const deltaStr =
          p.meanDelta === null
            ? "N/A"
            : `${p.meanDelta >= 0 ? "+" : ""}${(p.meanDelta * 100).toFixed(1)}pp`;
        lines.push(
          `| ${ARM_LABELS[p.armA] || p.armA} vs ${ARM_LABELS[p.armB] || p.armB} | n=${p.distinctRepos} | ${p.wins} | ${p.ties} | ${p.losses} | ${deltaStr} |`,
        );
      }
      lines.push(``);
    }

    const headerCols = presentArms.map((a) => ARM_LABELS[a] || a).join(" | ");
    const sepCols = presentArms.map(() => "---").join(" | ");
    const row = (label, fn) =>
      `| ${label} | ${presentArms.map((a) => fn(armSummaries[a])).join(" | ")} |`;

    lines.push(
      `## Operational Summary & Real Cost (n=${distinctReposCount} distinct repos; no pooled hallucination headline)`,
      ``,
      `| Metric | ${headerCols} |`,
      `| --- | ${sepCols} |`,
      row("Distinct repos evaluated", (s) => `n=${s.distinctReposCount}`),
      row(
        "Runs passing verification gates",
        (s) => `${s.passedVerificationCount}/${s.count}`,
      ),
      row(
        "Runs passing template-agnostic rubric",
        (s) => `${s.passedRubricCount}/${s.count}`,
      ),
      row(
        "Runs passing template-specific checks",
        (s) => `${s.passedTemplateChecksCount}/${s.count}`,
      ),
      row(
        "Runs with invalid file paths",
        (s) => `${s.reposWithInvalidPaths}/${s.count}`,
      ),
      row(
        "Runs with invalid scripts",
        (s) => `${s.reposWithInvalidCmds}/${s.count}`,
      ),
      row(
        "Runs with ungrounded env vars",
        (s) => `${s.reposWithBadEnv}/${s.count}`,
      ),
      row(
        "Runs with template check issues",
        (s) => `${s.reposWithQualityIssues}/${s.count}`,
      ),
      row("Claims judged", (s) => String(s.totalClaimsJudged)),
      row("Contradicted claims (count)", (s) => String(s.totalContradicted)),
      row("Unverifiable claims (count)", (s) => String(s.totalUnverifiable)),
      row("Avg README tokens", (s) => s.avgTokens.toLocaleString("en-US")),
      row(
        "Real cost per README (USD)",
        (s) => `$${s.costPerReadmeUsd.toFixed(5)}`,
      ),
      row("Total arm cost (USD)", (s) => `$${s.totalCostUsd.toFixed(5)}`),
      ``,
    );

    const hasBudgetComparison =
      presentArms.includes("rag-vector") &&
      presentArms.includes("rag-vector-40k");
    if (hasBudgetComparison) {
      const vec20 = aggregatedRows.filter((r) => r.mode === "rag-vector");
      const vec40ByRepo = new Map(
        aggregatedRows
          .filter((r) => r.mode === "rag-vector-40k")
          .map((r) => [r.repoId, r]),
      );
      const compared = vec20.filter((r) => vec40ByRepo.has(r.repoId));
      if (compared.length > 0) {
        const cmp20vs40 = computePairwiseWinTieLoss(
          results,
          "rag-vector-40k",
          "rag-vector",
        );
        lines.push(
          `## Context Budget Experiment: 20K vs 40K (rag-vector, n=${compared.length} distinct >20K repos)`,
          ``,
          `Pairwise (40K vs 20K): ${cmp20vs40.wins} wins / ${cmp20vs40.ties} ties / ${cmp20vs40.losses} losses across n=${cmp20vs40.distinctRepos} distinct repos.`,
          ``,
          `| Repo | 20K Contradicted | 20K Unverifiable | 20K Cost/README | 40K Contradicted | 40K Unverifiable | 40K Cost/README |`,
          `| --- | --- | --- | --- | --- | --- | --- |`,
        );
        for (const r20 of compared) {
          const r40 = vec40ByRepo.get(r20.repoId);
          lines.push(
            `| ${r20.repoName} | ${r20.hallucinationStr} | ${r20.unverifiableStr} | $${r20.costPerReadmeUsd.toFixed(5)} | ${r40.hallucinationStr} | ${r40.unverifiableStr} | $${r40.costPerReadmeUsd.toFixed(5)} |`,
          );
        }
        lines.push(``);
      }
    }

    const ragRowsWithContrib = aggregatedRows.filter(
      (r) => r.retrieverSummary && r.retrieverSummary !== "—",
    );
    if (ragRowsWithContrib.length > 0) {
      lines.push(
        `## Retriever Contributions to Final Context (Mean Chunks per Run Across n=${distinctReposCount} distinct repos)`,
        ``,
        `| Repo | Arm | Vector Chunks | BM25 Chunks | Exact Chunks | Graph Chunks |`,
        `| --- | --- | --- | --- | --- | --- |`,
      );
      const byRepoArmContribs = new Map();
      for (const res of results) {
        if (!res.retrieverContributions) continue;
        const key = `${res.repoName}::${res.mode}`;
        if (!byRepoArmContribs.has(key)) byRepoArmContribs.set(key, []);
        byRepoArmContribs.get(key).push(res.retrieverContributions);
      }
      for (const [key, list] of byRepoArmContribs.entries()) {
        const [repoName, arm] = key.split("::");
        const m = (k) =>
          `${avg(list.map((c) => c[k]?.chunks || 0)).toFixed(1)} (${Math.round(avg(list.map((c) => c[k]?.tokens || 0)))} tok)`;
        lines.push(
          `| ${repoName} | ${arm} | ${m("vector")} | ${m("bm25")} | ${m("exact")} | ${m("graph")} |`,
        );
      }
      lines.push(``);
    }
  }

  lines.push(
    `## Per-Repository Mean Results (n=${distinctReposCount} distinct repos; ${reps} rep(s)/arm)`,
    ``,
    `| Repo | Size | Arm | Gates | Rubric | Template Checks | Retrievers (V/B/E/G) | Invalid Paths | Invalid Cmds | Bad Env | Claims Judged | Contradicted (Mean / Min–Max) | Unverifiable (Mean / Min–Max) | Tokens | Cost/README (USD) | Total Cost (USD) |`,
    `| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |`,
  );

  for (const r of aggregatedRows) {
    lines.push(
      `| ${r.repoName} | ${r.size} | ${r.mode} | ${r.gatesLabel} | ${r.rubricLabel} | ${r.templateLabel} | ${r.retrieverSummary} | ${r.invalidPaths} | ${r.invalidCmds} | ${r.ungroundedEnv} | ${r.claimsJudged} | ${r.hallucinationStr} | ${r.unverifiableStr} | ${r.tokens} | $${r.costPerReadmeUsd.toFixed(5)} | $${r.costUsd.toFixed(5)} |`,
    );
  }

  if (dryRunEstimate) {
    lines.push(
      ``,
      `## DRY_RUN Pre-Flight Estimate`,
      ``,
      `- Estimated expected cost: $${Number(dryRunEstimate.expectedUsd || 0).toFixed(5)}`,
      `- Uncached upper bound (if 0% prompt cache): $${Number(dryRunEstimate.uncachedUsd || 0).toFixed(5)}`,
      `- Pre-flight abort threshold: $${Number(dryRunEstimate.maxAllowedUsd || 0.12).toFixed(2)}`,
    );
  }

  if (spendSummary) {
    lines.push(
      ``,
      `## Spend Ledger`,
      ``,
      `- Total recorded spend: $${Number(spendSummary.totalUsd || 0).toFixed(5)} / $${Number(spendSummary.hardCapUsd || 1).toFixed(2)} hard cap`,
      `- Today's spend: $${Number(spendSummary.todayUsd || 0).toFixed(5)} / $${Number(spendSummary.dailyCapUsd || 0.2).toFixed(2)} daily cap`,
      `- Circuit breaker open: ${spendSummary.circuitOpen ? "YES" : "NO"}`,
    );
  }

  return lines.join("\n") + "\n";
}
