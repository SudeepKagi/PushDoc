# PushDoc RAG v2 Evaluation Report

Generated: 2026-11-30T06:17:36.552Z
Config: 4 repos · 3 arms · 1 rep(s)/arm · no-cache=true

## Evaluated Repositories

| Repo    | Size   | Project Type | Source                                | Commit SHA     | Eligible Files | Total Tokens |
| ------- | ------ | ------------ | ------------------------------------- | -------------- | -------------- | ------------ |
| polka   | medium | api          | https://github.com/lukeed/polka       | `c36cf8b5d1a5` | 90             | 22,932       |
| bottle  | medium | api          | https://github.com/bottlepy/bottle    | `4bf4816ab208` | 39             | 49,141       |
| koa     | medium | api          | https://github.com/koajs/koa          | `22eb9fa6262c` | 117            | 107,431      |
| PushDoc | large  | web-app      | https://github.com/SudeepKagi/PushDoc | `04c36ffa881b` | 243            | 300,139      |

## Summary (Legacy vs RAG v2 vs Render-Legacy-Ctx)

| Metric                                      | Legacy            | RAG v2            | Render-Legacy-Ctx |
| ------------------------------------------- | ----------------- | ----------------- | ----------------- |
| Runs passing verification gates             | 4/4               | 4/4               | 3/4               |
| Runs passing template-agnostic rubric       | 3/4               | 4/4               | 4/4               |
| Runs passing template-specific checks       | 1/4               | 3/4               | 3/4               |
| Runs with invalid file paths                | 0/4               | 0/4               | 0/4               |
| Runs with invalid scripts                   | 0/4               | 0/4               | 0/4               |
| Runs with ungrounded env vars               | 0/4               | 0/4               | 1/4               |
| Runs with template check issues             | 3/4               | 1/4               | 1/4               |
| Claims judged                               | 72                | 72                | 72                |
| Contradicted hallucination (mean / min–max) | 0.0% (0.0%–0.0%)  | 0.0% (0.0%–0.0%)  | 1.4% (0.0%–5.6%)  |
| Unverifiable rate (mean / min–max)          | 4.2% (0.0%–11.1%) | 6.9% (5.6%–11.1%) | 4.2% (0.0%–5.6%)  |
| Avg README tokens                           | 954               | 1,419             | 1,381             |
| Real cost per README (USD)                  | $0.00388          | $0.00066          | $0.00070          |
| Total arm cost (USD)                        | $0.01552          | $0.00265          | $0.00279          |

## Retrieval vs Render-Legacy-Ctx (>20K Token Repos)

| Metric (>20K repos)                         | Legacy            | RAG v2            | Render-Legacy-Ctx |
| ------------------------------------------- | ----------------- | ----------------- | ----------------- |
| Gates passed                                | 4/4               | 4/4               | 3/4               |
| Rubric passed                               | 3/4               | 4/4               | 4/4               |
| Template checks passed                      | 1/4               | 3/4               | 3/4               |
| Claims judged                               | 72                | 72                | 72                |
| Contradicted hallucination (mean / min–max) | 0.0% (0.0%–0.0%)  | 0.0% (0.0%–0.0%)  | 1.4% (0.0%–5.6%)  |
| Unverifiable rate (mean / min–max)          | 4.2% (0.0%–11.1%) | 6.9% (5.6%–11.1%) | 4.2% (0.0%–5.6%)  |
| Real cost per README (USD)                  | $0.00388          | $0.00066          | $0.00070          |

## Per-Repository Results (Mean / Range Across 1 Repetitions)

| Repo    | Size   | Arm               | Gates | Rubric | Template Checks | Invalid Paths | Invalid Cmds | Bad Env | Claims Judged | Contradicted (Mean / Min–Max) | Unverifiable (Mean / Min–Max) | Tokens | Cost/README (USD) | Total Cost (USD) |
| ------- | ------ | ----------------- | ----- | ------ | --------------- | ------------- | ------------ | ------- | ------------- | ----------------------------- | ----------------------------- | ------ | ----------------- | ---------------- |
| PushDoc | large  | legacy            | 1/1   | 1/1    | 0/1 (1 iss)     | 0             | 0            | 0       | 18            | 0.0%                          | 0.0%                          | 1228   | $0.00323          | $0.00323         |
| PushDoc | large  | rag               | 1/1   | 1/1    | 1/1 (0 iss)     | 0             | 0            | 0       | 18            | 0.0%                          | 5.6%                          | 1283   | $0.00060          | $0.00060         |
| PushDoc | large  | render-legacy-ctx | 0/1   | 1/1    | 1/1 (0 iss)     | 0             | 0            | 3       | 18            | 5.6%                          | 0.0%                          | 1644   | $0.00073          | $0.00073         |
| bottle  | medium | legacy            | 1/1   | 0/1    | 0/1 (1 iss)     | 0             | 0            | 0       | 18            | 0.0%                          | 11.1%                         | 704    | $0.00367          | $0.00367         |
| bottle  | medium | rag               | 1/1   | 1/1    | 0/1 (1 iss)     | 0             | 0            | 0       | 18            | 0.0%                          | 11.1%                         | 1275   | $0.00072          | $0.00072         |
| bottle  | medium | render-legacy-ctx | 1/1   | 1/1    | 0/1 (1 iss)     | 0             | 0            | 0       | 18            | 0.0%                          | 5.6%                          | 1023   | $0.00063          | $0.00063         |
| koa     | medium | legacy            | 1/1   | 1/1    | 0/1 (1 iss)     | 0             | 0            | 0       | 18            | 0.0%                          | 5.6%                          | 1035   | $0.00492          | $0.00492         |
| koa     | medium | rag               | 1/1   | 1/1    | 1/1 (0 iss)     | 0             | 0            | 0       | 18            | 0.0%                          | 5.6%                          | 1463   | $0.00070          | $0.00070         |
| koa     | medium | render-legacy-ctx | 1/1   | 1/1    | 1/1 (0 iss)     | 0             | 0            | 0       | 18            | 0.0%                          | 5.6%                          | 1385   | $0.00075          | $0.00075         |
| polka   | medium | legacy            | 1/1   | 1/1    | 1/1 (0 iss)     | 0             | 0            | 0       | 18            | 0.0%                          | 0.0%                          | 849    | $0.00370          | $0.00370         |
| polka   | medium | rag               | 1/1   | 1/1    | 1/1 (0 iss)     | 0             | 0            | 0       | 18            | 0.0%                          | 5.6%                          | 1656   | $0.00062          | $0.00062         |
| polka   | medium | render-legacy-ctx | 1/1   | 1/1    | 1/1 (0 iss)     | 0             | 0            | 0       | 18            | 0.0%                          | 5.6%                          | 1470   | $0.00068          | $0.00068         |

## Spend Ledger

- Total recorded spend: $0.25123 / $1.00 hard cap
- Today's spend: $0.15133 / $0.30 daily cap
- Circuit breaker open: NO
