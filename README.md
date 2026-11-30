<div align="center">
  <img src="docs/images/banner.jpg" alt="PushDoc banner" width="100%" />

# PushDoc

Automated, budget-capped README generation from GitHub push events — deterministic templates filled with grounded prose slots, hybrid code retrieval, and verification gates.

<p>
  <img src="https://img.shields.io/github/last-commit/SudeepKagi/PushDoc?style=flat-square" alt="Last Commit" />
  <img src="https://img.shields.io/github/languages/top/SudeepKagi/PushDoc?style=flat-square" alt="Top Language" />
  <img src="https://img.shields.io/github/license/SudeepKagi/PushDoc?style=flat-square" alt="License" />
  <img src="https://img.shields.io/github/actions/workflow/status/SudeepKagi/PushDoc/ci.yml?style=flat-square" alt="CI" />
</p>

<p>
  <a href="#what-pushdoc-does">What PushDoc does</a> |
  <a href="#features">Features</a> |
  <a href="#tech-stack">Tech stack</a> |
  <a href="#quick-start">Quick start</a> |
  <a href="#safety-and-cost-controls">Safety and cost</a> |
  <a href="#rag-v2-results">RAG v2 results</a> |
  <a href="#limitations">Limitations</a>
</p>

</div>

## Table of Contents

- [What PushDoc does](#what-pushdoc-does)
- [Features](#features)
- [Tech stack](#tech-stack)
- [Quick start](#quick-start)
- [Safety and cost controls](#safety-and-cost-controls)
- [RAG v2 results](#rag-v2-results)
- [Limitations](#limitations)
- [Repository structure](#repository-structure)
- [License](#license)

## What PushDoc does

PushDoc listens for GitHub `push` webhooks on a connected repository's default branch, indexes source chunks and import/export graphs into Qdrant and MongoDB, and updates `README.md` using a deterministic template-first RAG v2 pipeline (`gpt-6-luna` + `text-embedding-3-small`) backed by a Redis spend governor and verification gates. Repositories that have not yet finished initial indexing fall back cleanly to the budget-capped legacy generator while queuing background ingestion. Run logs stream live to the React dashboard through Convex.

```mermaid
flowchart LR
  Webhook["GitHub Webhook"] --> Guards["HMAC + Dedupe + Loop Guards"]
  Guards --> Budget["Redis Budget Gate"]
  Budget --> Retrieve["Ingest + Hybrid Retrieve"]
  Retrieve --> Facts["Fact Sheet JSON"]
  Facts --> Render["Deterministic Render + Prose"]
  Render --> Gates["Verification Gates + Repair"]
  Gates --> PR["PR to pushdoc/readme"]
```

## Features

- **Webhook & loop guards:** Verifies `x-hub-signature-256` HMAC-SHA256 signatures, deduplicates deliveries in Redis, restricts triggers to default-branch pushes, drops bot and README-only commits, and coalesces bursts under a `600s` per-repo cooldown ([`github.controller.js`](server/src/controllers/github.controller.js), [`github.routes.js`](server/src/routes/github.routes.js)).
- **Background ingestion & redaction:** Walks scannable files, redacts secrets before indexing, splits code into AST/block chunks (`RepoChunk`), extracts symbol definitions and import edges (`SymbolDef`, `SymbolEdge`), and embeds chunks into `768`-dim Qdrant collections ([`ingest.worker.js`](server/src/jobs/ingest.worker.js), [`chunker.js`](server/src/rag/chunker.js), [`embedder.js`](server/src/rag/embedder.js), [`qdrant.client.js`](server/src/rag/qdrant.client.js), [`symbol.graph.js`](server/src/rag/symbol.graph.js), [`secret.scanner.js`](server/src/rag/secret.scanner.js)).
- **Hybrid 4-signal retrieval:** Combines Qdrant semantic search, BM25 lexical ranking, exact manifest/changed-file lookup, and 1-hop symbol-graph neighbors with Reciprocal Rank Fusion (`RRF`), running section-aware queries in `full` mode and wrapping code in `<data untrusted="true">` tags up to `20K` tokens ([`retriever.js`](server/src/rag/retriever.js), [`bm25.js`](server/src/rag/bm25.js), [`context.builder.js`](server/src/rag/context.builder.js)).
- **Template-first synthesis & verification gates:** Extracts a schema-validated JSON fact sheet with `file:line` sidecar citations, renders badges/tables/Mermaid deterministically, fills constrained prose slots (or patches targeted sections), validates paths/scripts/env vars/links/Mermaid syntax, allows at most `1` repair call, sanitizes outputs, and opens a pull request under `FORCE_PR_MODE=true` ([`pipeline.js`](server/src/rag/pipeline.js), [`fact.sheet.js`](server/src/rag/fact.sheet.js), [`prose.slots.js`](server/src/rag/prose.slots.js), [`renderer.js`](server/src/rag/renderer.js), [`patcher.js`](server/src/rag/patcher.js), [`gates.js`](server/src/rag/gates.js), [`repairer.js`](server/src/rag/repairer.js), [`output.sanitizer.js`](server/src/rag/output.sanitizer.js), [`git.worker.js`](server/src/utils/git.worker.js)).
- **Atomic spend governance & token encryption:** Reserves worst-case cost and reconciles actual OpenAI token usage atomically via Redis Lua scripts, trips a circuit breaker after repeated failures, and encrypts stored GitHub OAuth tokens with AES-256-GCM ([`budget.governor.js`](server/src/rag/budget.governor.js), [`openai.client.js`](server/src/rag/openai.client.js), [`crypto.js`](server/src/utils/crypto.js)).
- **Dashboard, live logs & notifications:** Provides GitHub OAuth sign-in, repo activation, commit/PR toggles, live Convex step streaming, and Resend email alerts ([`client/src/`](client/src), [`convex-server/convex/`](convex-server/convex), [`convex.service.js`](server/src/services/convex.service.js), [`email.js`](server/src/email/email.js)).

## Tech stack

| Layer              | Technologies                                                                                                                                                                                                                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend           | ![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB) ![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white) ![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white) |
| Backend & Queue    | ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) ![Express](https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white) BullMQ + ioredis                                                                                     |
| Databases & Vector | ![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=flat-square&logo=mongodb&logoColor=white) ![Redis](https://img.shields.io/badge/Redis-DC382D?style=flat-square&logo=redis&logoColor=white) Qdrant                                                                                                       |
| LLM & Embeddings   | OpenAI (`gpt-6-luna`, `text-embedding-3-small`) · Gemini · Sarvam AI                                                                                                                                                                                                                                                 |
| Realtime & Email   | Convex · Resend                                                                                                                                                                                                                                                                                                      |
| Tooling & Tests    | ![Vitest](https://img.shields.io/badge/Vitest-6E9F18?style=flat-square&logo=vitest&logoColor=white) ![ESLint](https://img.shields.io/badge/ESLint-4B32C3?style=flat-square&logo=eslint&logoColor=white) Prettier · pnpm `10.20.0`                                                                                    |

## Quick start

Prerequisites: Node.js `>=20`, `pnpm@10.20.0`, MongoDB, Redis, Qdrant, a Convex deployment, and a GitHub OAuth App.

```sh
git clone https://github.com/SudeepKagi/PushDoc && cd PushDoc
pnpm install

# Start MongoDB and Redis locally
docker compose -f docker-compose.devlopment-setup.yml up -d mongo redis

# Copy environment templates and fill in local values
cp server/.env.example server/.env
cp client/.env.example client/.env
cp convex-server/.env.example convex-server/.env.local
```

Run development processes:

```sh
pnpm dev:convex                  # Start Convex dev deployment
pnpm dev                         # Start client dashboard and Express API server
pnpm --filter server worker:ingest # Optional standalone ingest worker process
```

Run checks and production build:

```sh
pnpm lint
pnpm typecheck
pnpm format:check
pnpm test
pnpm build
```

Production container / server start:

```sh
pnpm --filter server start
# or via Docker (from server/):
docker build -t pushdoc-server ./server
```

### Environment variables

All variable names match [`server/.env.example`](server/.env.example), [`client/.env.example`](client/.env.example), and [`convex-server/.env.example`](convex-server/.env.example). Production deployments set `OWN_REPOS_ONLY=true` and `FORCE_PR_MODE=true`.

#### Core (`server/.env`, `client/.env`, `convex-server/.env.local`)

| Variable                                                            | Side            | Purpose / Default                                                   |
| ------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------- |
| `PORT`                                                              | Server          | HTTP port (`3000`)                                                  |
| `NODE_ENV`                                                          | Server          | `development` or `production`                                       |
| `LOG_LEVEL`                                                         | Server          | Winston log level (`info`)                                          |
| `FRONTEND_URL`                                                      | Server          | Dashboard origin (`http://localhost:5173`)                          |
| `BACKEND_URL`                                                       | Server          | Public API base URL (`http://localhost:3000`)                       |
| `MONGO_URI`                                                         | Server          | MongoDB URI (`mongodb://localhost:27017/pushdoc`, or `MONGODB_URI`) |
| `JWT_SECRET`                                                        | Server          | Session JWT signing secret                                          |
| `GITHUB_TOKEN_SECRET`                                               | Server          | `64`-char hex key for AES-256-GCM token encryption                  |
| `GITHUB_WEBHOOK_SECRET`                                             | Server          | HMAC-SHA256 webhook verification secret                             |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` / `GITHUB_CALLBACK_URL` | Server          | GitHub OAuth app credentials                                        |
| `CONVEX_URL`                                                        | Server / Convex | Convex deployment URL                                               |
| `CONVEX_DEPLOYMENT`                                                 | Convex          | Convex deployment identifier                                        |
| `GEMINI_API_KEY1`..`3` / `SARVAM_API_KEY`                           | Server          | Legacy fallback LLM keys                                            |
| `RESEND_API_KEY` / `SUCCESS_EMAIL_ID` / `FAILED_EMAIL_ID`           | Server          | Optional email notifications                                        |
| `ADMIN_GITHUB_USERNAMES` / `ADMIN_EMAILS`                           | Server          | Comma-separated admin allowlists                                    |
| `README_FILE_NAME`                                                  | Server          | Target documentation filename (`README.md`)                         |
| `VITE_BACKEND_URL` / `VITE_CONVEX_URL`                              | Client          | Frontend API and Convex endpoints                                   |
| `VITE_PUBLIC_POSTHOG_PROJECT_TOKEN` / `VITE_PUBLIC_POSTHOG_HOST`    | Client          | Optional PostHog analytics                                          |

#### OpenAI + Budget

| Variable         | Side   | Purpose / Default                                                                                                 |
| ---------------- | ------ | ----------------------------------------------------------------------------------------------------------------- |
| `OPENAI_API_KEY` | Server | Scoped OpenAI API key for `gpt-6-luna` and `text-embedding-3-small`                                               |
| `EVAL_DAILY_CAP` | Server | Eval-only daily USD ceiling (`0.20` default; clamped at `0.30` for `eval-*` runs; production remains `$0.20`/day) |

#### Qdrant + Redis

| Variable                            | Side   | Purpose / Default                                                                                          |
| ----------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------- |
| `QDRANT_URL`                        | Server | Qdrant HTTP endpoint (`http://localhost:6333`)                                                             |
| `QDRANT_API_KEY`                    | Server | Qdrant API key (optional for local Qdrant)                                                                 |
| `REDIS_HOST` / `REDIS_PORT`         | Server | Redis host/port (`localhost` / `6379`)                                                                     |
| `REDIS_USERNAME` / `REDIS_PASSWORD` | Server | Redis ACL credentials (`default` / empty locally)                                                          |
| `REDIS_URL`                         | Server | Optional full Redis connection string (overrides host/port fields)                                         |
| `SEPARATE_INGEST_WORKER`            | Server | Set `true` to run `pnpm --filter server worker:ingest` separately from the API server (`false` by default) |

#### Safety flags

| Variable         | Dev default | Production recommended                   | Purpose                                                                           |
| ---------------- | ----------- | ---------------------------------------- | --------------------------------------------------------------------------------- |
| `LLM_ENABLED`    | `true`      | `false` on initial deploy until verified | Master kill switch blocking all LLM generation calls                              |
| `RAG_ENABLED`    | `true`      | `true`                                   | Enables RAG v2 path for indexed repositories                                      |
| `FORCE_PR_MODE`  | `true`      | **`true`**                               | Forces `pushdoc/readme` pull request delivery instead of direct pushes            |
| `OWN_REPOS_ONLY` | `false`     | **`true`**                               | Restricts repo listing/activation to repositories owned by the authenticated user |
| `DRY_RUN`        | `false`     | `false`                                  | Logs prompts without calling OpenAI                                               |
| `FIXTURE_MODE`   | `false`     | `false`                                  | Serves recorded fixtures offline with zero network spend                          |

## Safety and cost controls

<details>
<summary><b>Hard caps, token bounds, and guardrails</b></summary>

- **Hard USD caps ([`budget.governor.js`](server/src/rag/budget.governor.js)):** Enforced atomically in Redis via Lua `reserve` + `reconcile`: `$1.00` total hard cap, `$0.20`/day production cap (`$0.02`/run cap), max `3` generations per repo per day, `600s` per-repo webhook cooldown, and a circuit breaker opening for `900s` after `3` consecutive API failures.
- **Model & token caps ([`openai.client.js`](server/src/rag/openai.client.js), [`pipeline.js`](server/src/rag/pipeline.js), [`context.builder.js`](server/src/rag/context.builder.js)):** Uses `gpt-6-luna` (`low` reasoning effort by default; outputs capped at `2K` fact-sheet, `2K` prose/patch, `1K` repair) and `text-embedding-3-small` (`768` dims, capped at `400K` tokens per repo); RAG retrieval context is bounded to `20K` tokens; `full` mode runs `<=3` calls and `patch` mode runs `<=2` calls.
- **Prompt & output safety ([`secret.scanner.js`](server/src/rag/secret.scanner.js), [`gates.js`](server/src/rag/gates.js), [`repairer.js`](server/src/rag/repairer.js), [`output.sanitizer.js`](server/src/rag/output.sanitizer.js)):** Redacts detected secrets before embedding, wraps untrusted repository chunks in `<data untrusted="true">`, removes `file:line` citations from public READMEs via `.evidence.json` sidecars, verifies paths/scripts/env vars/links/Mermaid deterministically, and never retries permanent validation/budget errors on BullMQ.

</details>

## RAG v2 results

Retrieval/vector benefit not demonstrated; eval ran without live vector search. Differences are within noise at n=4 repos, one README per repo per arm.

Evaluated in [`evals/results/judge-rejudged.md`](evals/results/judge-rejudged.md) across **4 repositories** (`polka`, `bottle`, `koa`, `PushDoc`), **1 README per repository per arm** (**72 claims per arm**), using shared line-numbered evidence up to `30K` tokens:

| Arm                   | Verification gates passed | Template-agnostic rubric passed | Contradicted claims (72/arm) | End-to-end cost / README |
| --------------------- | ------------------------- | ------------------------------- | ---------------------------- | ------------------------ |
| **RAG v2** (`rag`)    | `4/4`                     | `4/4`                           | `0.0%` (`0.0%–0.0%`)         | `$0.00366`               |
| **Render-Legacy-Ctx** | `3/4`                     | `4/4`                           | `1.4%` (`0.0%–5.6%`)         | `$0.00340`               |
| **Legacy**            | `4/4`                     | `3/4`                           | `0.0%` (`0.0%–0.0%`)         | `$0.00304`               |

- _(The separate cached 30K `--judge-only` re-evaluation pass cost `$0.00066` (`RAG v2`), `$0.00070` (`Render-Legacy-Ctx`), and `$0.00388` (`Legacy`) per README; `unverifiable` rates were `6.9%`, `4.2%`, and `4.2%` respectively.)_
- **Safety features covered:** Redis atomic budget governor (`$1.00` total, `$0.20`/day prod, `$0.02`/run, `3`/repo/day, `600s` cooldown, `900s` circuit breaker), `FORCE_PR_MODE`, `OWN_REPOS_ONLY`, HMAC-SHA256 webhooks, `[skip ci]` loop breaker, `<data untrusted="true">` tagging, output sanitization, deterministic gates, and `LLM_ENABLED` / `RAG_ENABLED` / `DRY_RUN` / `FIXTURE_MODE` switches.

## Limitations

- **No live vector evaluation:** The saved 3-arm comparison ran without live Qdrant/embedding search (`rag-vector` with `text-embedding-3-small` is implemented and tested offline in `FIXTURE_MODE`, not yet run live).
- **`20K` vs `40K` context experiment untested live:** The 6-repo (`polka`, `bottle`, `koa`, `express`, `zod`, `PushDoc`) `20K` vs `40K` live generation run aborted at the `$0.15` `DRY_RUN` pre-flight gate (`$0.21508` estimate vs `$0.148674` remaining daily headroom).
- **Indexing prerequisite:** Repositories with `ingestStatus !== "ready"` take the budget-gated legacy generation path (`maxPromptTokens: 20_000`) while background ingestion catches up.
- **No automated deployment pipeline in repo:** CI (`.github/workflows/ci.yml`) runs format, lint, typecheck, test, and build only; hosting targets require manual environment setup and deployment triggers.

## Repository structure

```text
PushDoc/
  .github/          # CI workflow (format, lint, typecheck, test, build) and Dependabot
  .husky/           # commitlint, lint-staged pre-commit, and pre-push verification hooks
  client/           # React 19 + Vite dashboard (Vercel SPA rewrite in client/vercel.json)
    public/         # Static public assets and icons
    src/            # Dashboard pages, AuthContext, API client, UI components
  convex-server/    # Real-time run-log streaming backend
    convex/         # Convex schema and mutations/queries
  docs/             # Architecture notes, images, and manual webhook loop-test guide
  evals/            # Offline/live RAG benchmark reports and saved README artifacts
    results/        # Evaluation JSON/Markdown reports, judge sidecars, diagnostics
  server/           # Express 5 API, webhook handler, BullMQ workers, RAG v2, and eval harness
    evals/          # Fixture JSON responses and synthetic repository specs
    src/            # API routes, controllers, schemas, RAG modules, workers, and Vitest suites
```

## License

PushDoc is licensed under the [GNU Affero General Public License v3.0](LICENSE).
