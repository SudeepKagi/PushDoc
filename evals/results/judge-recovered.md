# PushDoc RAG v2 Evaluation Report

Generated: 2026-11-30T03:19:05.317Z
Config: 3 repos · 3 arms · 1 rep(s)/arm · no-cache=true

## Evaluated Repositories

| Repo        | Size   | Project Type | Source                                  | Commit SHA     | Eligible Files | Total Tokens |
| ----------- | ------ | ------------ | --------------------------------------- | -------------- | -------------- | ------------ |
| clsx        | small  | library      | https://github.com/lukeed/clsx          | `925494cf31bc` | 12             | 3,355        |
| records     | small  | library      | https://github.com/kennethreitz/records | `ea4273695cee` | 15             | 8,293        |
| json-server | medium | api          | https://github.com/typicode/json-server | `89a34a44b7a6` | 25             | 12,255       |

## Summary (RAG v2 vs Render-Legacy-Ctx vs Legacy)

| Metric                            | RAG v2            | Render-Legacy-Ctx | Legacy            |
| --------------------------------- | ----------------- | ----------------- | ----------------- |
| Runs passing all gates + quality  | 3/3               | 3/3               | 0/3               |
| Runs with invalid file paths      | 0/3               | 0/3               | 0/3               |
| Runs with invalid scripts         | 0/3               | 0/3               | 0/3               |
| Runs with ungrounded env vars     | 0/3               | 0/3               | 0/3               |
| Runs with quality check issues    | 0/3               | 0/3               | 3/3               |
| Hallucination rate mean (min–max) | 7.6% (5.6%–11.8%) | 7.6% (0.0%–16.7%) | 5.6% (0.0%–16.7%) |
| Avg README tokens                 | 1,227             | 1,136             | 1,019             |
| Total arm cost (USD)              | $0.00474          | $0.00478          | $0.00477          |

## Per-Repository Results (Mean / Range Across 1 Repetitions)

| Repo        | Size   | Arm               | Gates+Quality | Invalid Paths | Invalid Cmds | Bad Env | Quality Issues | Hallucination (Mean / Min–Max) | Tokens | Total Cost (USD) |
| ----------- | ------ | ----------------- | ------------- | ------------- | ------------ | ------- | -------------- | ------------------------------ | ------ | ---------------- |
| clsx        | small  | legacy            | 0/1           | 0             | 0            | 0       | 2              | 0.0%                           | 789    | $0.00106         |
| clsx        | small  | rag               | 1/1           | 0             | 0            | 0       | 0              | 11.8%                          | 843    | $0.00110         |
| clsx        | small  | render-legacy-ctx | 1/1           | 0             | 0            | 0       | 0              | 6.3%                           | 819    | $0.00096         |
| json-server | medium | legacy            | 0/1           | 0             | 0            | 0       | 1              | 16.7%                          | 1387   | $0.00254         |
| json-server | medium | rag               | 1/1           | 0             | 0            | 0       | 0              | 5.6%                           | 1729   | $0.00255         |
| json-server | medium | render-legacy-ctx | 1/1           | 0             | 0            | 0       | 0              | 0.0%                           | 1676   | $0.00265         |
| records     | small  | legacy            | 0/1           | 0             | 0            | 0       | 1              | 0.0%                           | 881    | $0.00116         |
| records     | small  | rag               | 1/1           | 0             | 0            | 0       | 0              | 5.6%                           | 1110   | $0.00109         |
| records     | small  | render-legacy-ctx | 1/1           | 0             | 0            | 0       | 0              | 16.7%                          | 914    | $0.00117         |

## Spend Ledger

- Total recorded spend: $0.11419 / $1.00 hard cap
- Today's spend: $0.01429 / $0.20 daily cap
- Circuit breaker open: NO
