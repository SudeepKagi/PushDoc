# PushDoc RAG v2 Evaluation Report

Generated: 2026-11-30T03:58:12.825Z
Config: 4 repos · 3 arms · 3 rep(s)/arm · no-cache=true

## Evaluated Repositories

| Repo    | Size   | Project Type | Source                                | Commit SHA     | Eligible Files | Total Tokens |
| ------- | ------ | ------------ | ------------------------------------- | -------------- | -------------- | ------------ |
| polka   | medium | api          | https://github.com/lukeed/polka       | `c36cf8b5d1a5` | 90             | 22,932       |
| bottle  | medium | api          | https://github.com/bottlepy/bottle    | `4bf4816ab208` | 39             | 49,141       |
| koa     | medium | api          | https://github.com/koajs/koa          | `22eb9fa6262c` | 117            | 107,431      |
| PushDoc | large  | web-app      | https://github.com/SudeepKagi/PushDoc | `04c36ffa881b` | 243            | 300,139      |

## Summary (RAG v2 vs Render-Legacy-Ctx vs Legacy)

| Metric                                | RAG v2             | Render-Legacy-Ctx  | Legacy             |
| ------------------------------------- | ------------------ | ------------------ | ------------------ |
| Runs passing verification gates       | 11/11              | 11/11              | 10/11              |
| Runs passing template-agnostic rubric | 11/11              | 11/11              | 8/11               |
| Runs passing template-specific checks | 10/11              | 10/11              | 2/11               |
| Runs with invalid file paths          | 0/11               | 0/11               | 0/11               |
| Runs with invalid scripts             | 0/11               | 0/11               | 1/11               |
| Runs with ungrounded env vars         | 0/11               | 0/11               | 0/11               |
| Runs with template check issues       | 1/11               | 1/11               | 9/11               |
| Claims judged                         | 198                | 197                | 198                |
| Hallucination rate mean (min–max)     | 15.7% (0.0%–44.4%) | 15.7% (0.0%–38.9%) | 25.8% (0.0%–66.7%) |
| Avg README tokens                     | 1,428              | 1,389              | 953                |
| Real cost per README (USD)            | $0.00366           | $0.00340           | $0.00304           |
| Total arm cost (USD)                  | $0.04031           | $0.03742           | $0.03349           |

## Retrieval vs Render-Legacy-Ctx (>20K Token Repos)

| Metric (>20K repos)               | RAG v2             | Render-Legacy-Ctx  | Legacy             |
| --------------------------------- | ------------------ | ------------------ | ------------------ |
| Gates passed                      | 11/11              | 11/11              | 10/11              |
| Rubric passed                     | 11/11              | 11/11              | 8/11               |
| Template checks passed            | 10/11              | 10/11              | 2/11               |
| Claims judged                     | 198                | 197                | 198                |
| Hallucination rate mean (min–max) | 15.7% (0.0%–44.4%) | 15.7% (0.0%–38.9%) | 25.8% (0.0%–66.7%) |
| Real cost per README (USD)        | $0.00366           | $0.00340           | $0.00304           |

## Per-Repository Results (Mean / Range Across 3 Repetitions)

| Repo    | Size   | Arm               | Gates | Rubric | Template Checks | Invalid Paths | Invalid Cmds | Bad Env | Claims Judged | Hallucination (Mean / Min–Max) | Tokens | Cost/README (USD) | Total Cost (USD) |
| ------- | ------ | ----------------- | ----- | ------ | --------------- | ------------- | ------------ | ------- | ------------- | ------------------------------ | ------ | ----------------- | ---------------- |
| polka   | medium | rag               | 2/2   | 2/2    | 2/2 (0 iss)     | 0             | 0            | 0       | 36            | 0.0% (0.0%–0.0%)               | 1662   | $0.00410          | $0.00820         |
| polka   | medium | render-legacy-ctx | 2/2   | 2/2    | 2/2 (0 iss)     | 0             | 0            | 0       | 36            | 2.8% (0.0%–5.6%)               | 1477   | $0.00377          | $0.00754         |
| polka   | medium | legacy            | 2/2   | 1/2    | 1/2 (1 iss)     | 0             | 0            | 0       | 36            | 8.3% (5.6%–11.1%)              | 871    | $0.00340          | $0.00680         |
| bottle  | medium | rag               | 3/3   | 3/3    | 2/3 (0 iss)     | 0             | 0            | 0       | 54            | 9.3% (5.6%–11.1%)              | 1337   | $0.00275          | $0.00825         |
| bottle  | medium | render-legacy-ctx | 3/3   | 3/3    | 2/3 (0 iss)     | 0             | 0            | 0       | 53            | 15.1% (11.1%–17.6%)            | 1002   | $0.00310          | $0.00929         |
| bottle  | medium | legacy            | 3/3   | 1/3    | 0/3 (1 iss)     | 0             | 0            | 0       | 54            | 16.7% (11.1%–22.2%)            | 709    | $0.00288          | $0.00864         |
| koa     | medium | rag               | 3/3   | 3/3    | 3/3 (0 iss)     | 0             | 0            | 0       | 54            | 11.1% (5.6%–16.7%)             | 1417   | $0.00324          | $0.00973         |
| koa     | medium | render-legacy-ctx | 3/3   | 3/3    | 3/3 (0 iss)     | 0             | 0            | 0       | 54            | 5.6% (5.6%–5.6%)               | 1406   | $0.00325          | $0.00975         |
| koa     | medium | legacy            | 3/3   | 3/3    | 1/3 (1 iss)     | 0             | 0            | 0       | 54            | 11.1% (0.0%–22.2%)             | 1053   | $0.00296          | $0.00888         |
| PushDoc | large  | rag               | 3/3   | 3/3    | 3/3 (0 iss)     | 0             | 0            | 0       | 54            | 37.0% (27.8%–44.4%)            | 1375   | $0.00471          | $0.01413         |
| PushDoc | large  | render-legacy-ctx | 3/3   | 3/3    | 3/3 (0 iss)     | 0             | 0            | 0       | 54            | 35.2% (33.3%–38.9%)            | 1698   | $0.00362          | $0.01085         |
| PushDoc | large  | legacy            | 2/3   | 3/3    | 0/3 (1 iss)     | 0             | 0            | 0       | 54            | 61.1% (55.6%–66.7%)            | 1154   | $0.00305          | $0.00916         |

## DRY_RUN Pre-Flight Estimate

- Estimated expected cost: $0.05287
- Uncached upper bound (if 0% prompt cache): $0.07223
- Pre-flight abort threshold: $0.12

## Spend Ledger

- Total recorded spend: $0.23026 / $1.00 hard cap
- Today's spend: $0.13036 / $0.30 daily cap
- Circuit breaker open: NO
