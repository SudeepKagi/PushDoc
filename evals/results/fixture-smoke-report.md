> [!WARNING]
> **fixture data, not valid for accuracy claims**

# PushDoc RAG v2 Evaluation Report

Generated: 2026-11-28T11:05:46.577Z
Config: 5 repos · 3 arms · 1 rep(s)/arm · no-cache=false

## Evaluated Repositories

| Repo        | Size   | Project Type | Source                                  | Commit SHA     | Eligible Files | Total Tokens |
| ----------- | ------ | ------------ | --------------------------------------- | -------------- | -------------- | ------------ |
| clsx        | small  | library      | https://github.com/lukeed/clsx          | `925494cf31bc` | 12             | 3,355        |
| records     | small  | library      | https://github.com/kennethreitz/records | `ea4273695cee` | 15             | 8,293        |
| json-server | medium | api          | https://github.com/typicode/json-server | `89a34a44b7a6` | 25             | 12,255       |
| polka       | medium | api          | https://github.com/lukeed/polka         | `c36cf8b5d1a5` | 90             | 22,932       |
| PushDoc     | large  | web-app      | https://github.com/SudeepKagi/PushDoc   | `04c36ffa881b` | 243            | 3,00,139     |

## Summary (RAG v2 vs Render-Legacy-Ctx vs Legacy)

| Metric                              | RAG v2             | Render-Legacy-Ctx  | Legacy             |
| ----------------------------------- | ------------------ | ------------------ | ------------------ |
| Runs passing all gates + quality    | 5/5                | 5/5                | 0/5                |
| Runs with invalid file paths        | 0/5                | 0/5                | 0/5                |
| Runs with invalid scripts           | 0/5                | 0/5                | 0/5                |
| Runs with ungrounded env vars       | 0/5                | 0/5                | 0/5                |
| Runs with quality check issues      | 0/5                | 0/5                | 5/5                |
| Hallucination rate mean (minâ€“max) | 0.0% (0.0%â€“0.0%) | 0.0% (0.0%â€“0.0%) | 0.0% (0.0%â€“0.0%) |
| Avg README tokens                   | 851                | 790                | 30                 |
| Total arm cost (USD)                | $0.00000           | $0.00000           | $0.00000           |

## Per-Repository Results (Mean / Range Across 1 Repetitions)

| Repo        | Size   | Arm               | Gates+Quality | Invalid Paths | Invalid Cmds | Bad Env | Quality Issues | Hallucination (Mean / Minâ€“Max) | Tokens | Total Cost (USD) |
| ----------- | ------ | ----------------- | ------------- | ------------- | ------------ | ------- | -------------- | -------------------------------- | ------ | ---------------- |
| clsx        | small  | rag               | 1/1           | 0             | 0            | 0       | 0              | 0.0%                             | 655    | $0.00000         |
| clsx        | small  | render-legacy-ctx | 1/1           | 0             | 0            | 0       | 0              | 0.0%                             | 655    | $0.00000         |
| clsx        | small  | legacy            | 0/1           | 0             | 0            | 0       | 1              | 0.0%                             | 28     | $0.00000         |
| records     | small  | rag               | 1/1           | 0             | 0            | 0       | 0              | 0.0%                             | 420    | $0.00000         |
| records     | small  | render-legacy-ctx | 1/1           | 0             | 0            | 0       | 0              | 0.0%                             | 420    | $0.00000         |
| records     | small  | legacy            | 0/1           | 0             | 0            | 0       | 1              | 0.0%                             | 32     | $0.00000         |
| json-server | medium | rag               | 1/1           | 0             | 0            | 0       | 0              | 0.0%                             | 1090   | $0.00000         |
| json-server | medium | render-legacy-ctx | 1/1           | 0             | 0            | 0       | 0              | 0.0%                             | 1090   | $0.00000         |
| json-server | medium | legacy            | 0/1           | 0             | 0            | 0       | 2              | 0.0%                             | 31     | $0.00000         |
| polka       | medium | rag               | 1/1           | 0             | 0            | 0       | 0              | 0.0%                             | 1172   | $0.00000         |
| polka       | medium | render-legacy-ctx | 1/1           | 0             | 0            | 0       | 0              | 0.0%                             | 870    | $0.00000         |
| polka       | medium | legacy            | 0/1           | 0             | 0            | 0       | 2              | 0.0%                             | 29     | $0.00000         |
| PushDoc     | large  | rag               | 1/1           | 0             | 0            | 0       | 0              | 0.0%                             | 917    | $0.00000         |
| PushDoc     | large  | render-legacy-ctx | 1/1           | 0             | 0            | 0       | 0              | 0.0%                             | 917    | $0.00000         |
| PushDoc     | large  | legacy            | 0/1           | 0             | 0            | 0       | 2              | 0.0%                             | 29     | $0.00000         |

## DRY_RUN Pre-Flight Estimate

- Estimated expected cost: $0.04467
- Uncached upper bound (if 0% prompt cache): $0.04467
- Pre-flight abort threshold: $0.10

## Spend Ledger

- Total recorded spend: $0.00000 / $1.00 hard cap
- Today's spend: $0.00000 / $0.20 daily cap
- Circuit breaker open: NO
