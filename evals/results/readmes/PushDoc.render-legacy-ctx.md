<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:20232A,100:646CFF&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# PushDoc

PushDoc is a web app for users accessing landing, login, dashboard, profile, logs, and admin pages.

![Last Commit](https://img.shields.io/github/last-commit/SudeepKagi/PushDoc?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/SudeepKagi/PushDoc?style=flat-square) ![License](https://img.shields.io/github/license/SudeepKagi/PushDoc?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/SudeepKagi/PushDoc/ci.yml?style=flat-square)

</div>

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Installation](#installation)
- [Configuration](#configuration)
- [Usage](#usage)
- [API Reference](#api-reference)
- [Project Structure](#project-structure)
- [Tests](#tests)
- [License](#license)

## Overview

PushDoc provides routed pages and client-side authentication, along with onboarding progress and log handling. Its stack includes a React client, an Express server, Convex backend functions, and MongoDB data access through Mongoose.

## Features

- Provides routed landing, login, dashboard, profile, logs, and admin pages
- Verifies access tokens and maintains client authentication state
- Fetches and updates onboarding progress, including checklist polling
- Stores and retrieves log messages through Convex functions
- Starts scheduled jobs after connecting to the database

## Tech Stack

| Layer                                    | Technologies                                                                                                                                                                                    |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend                                 | ![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB) ![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white) |
| Backend                                  | ![Express](https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white)                                                                                          |
| Backend functions and client integration | ![Convex](https://img.shields.io/badge/Convex-444444?style=flat-square)                                                                                                                         |
| Server data access                       | ![MongoDB via Mongoose](https://img.shields.io/badge/MongoDB_via_Mongoose-444444?style=flat-square)                                                                                             |
| Client analytics                         | ![PostHog](https://img.shields.io/badge/PostHog-444444?style=flat-square)                                                                                                                       |
| Testing                                  | ![Vitest](https://img.shields.io/badge/Vitest-6E9F18?style=flat-square&logo=vitest&logoColor=white)                                                                                             |

## Architecture

The React client renders the app routes and provides the authentication context. The authentication context sends requests through the API client.

```mermaid
flowchart LR
  client["React Client"]
  app["App Routes"]
  auth["Auth Context"]
  api["API Client"]
  server["Express Server"]
  convex["Convex Functions"]
  client -->|"renders"| app
  client -->|"provides"| auth
  auth -->|"requests"| api
```

- `client` — `client/src/main.jsx`
- `app` — `client/src/App.jsx`
- `auth` — `client/src/context/AuthContext.jsx`
- `api` — `client/src/lib/api.js`
- `server` — `server/src/index.js`
- `convex` — `convex-server/convex/http.ts`

## Installation

```bash
git clone https://github.com/SudeepKagi/PushDoc.git
cd PushDoc
npm install
```

## Configuration

<details>
<summary>Environment variables (9)</summary>

| Variable                            | Default                    | Description                           |
| ----------------------------------- | -------------------------- | ------------------------------------- |
| `PORT`                              | `3000`                     | Server listen port                    |
| `FRONTEND_URL`                      | —                          | Additional allowed browser origin     |
| `NODE_ENV`                          | `development`              | Runtime environment logged at startup |
| `VITE_CONVEX_URL`                   | —                          | Convex deployment URL                 |
| `VITE_PUBLIC_POSTHOG_PROJECT_TOKEN` | —                          | PostHog project token                 |
| `VITE_PUBLIC_POSTHOG_HOST`          | `https://us.i.posthog.com` | PostHog API host                      |
| `GITHUB_TOKEN_SECRET`               | —                          | Vitest environment value              |
| `JWT_SECRET`                        | —                          | Vitest environment value              |
| `GITHUB_WEBHOOK_SECRET`             | —                          | Vitest environment value              |

</details>

## Usage

- `pnpm --filter client dev` — defined in `package.json`
- `pnpm --filter server dev` — defined in `package.json`
- `pnpm --filter convex-server exec convex dev` — defined in `package.json`
- `vite` — defined in `client/package.json`
- `node src/index.js` — defined in `server/package.json`

## API Reference

<details>
<summary>Endpoints (4)</summary>

| Method | Path        | Description                      |
| ------ | ----------- | -------------------------------- |
| `GET`  | `/`         | Returns server availability text |
| `GET`  | `/health`   | Returns server health and uptime |
| `GET`  | `/cleanup`  | Enqueues a stale log sweep       |
| `GET`  | `/api/test` | Returns a Convex test response   |

</details>

## Project Structure

<details>
<summary>Directory layout (depth 2)</summary>

```
├── .agents/skills/12-principles-of-animation/SKILL.md
├── .agents/skills/apple-design/SKILL.md
├── .agents/skills/better-ui/SKILL.md
├── .agents/skills/better-ui/agents/openai.yaml
├── .agents/skills/better-ui/animations.md
├── .agents/skills/better-ui/enter-exit.md
├── .agents/skills/better-ui/icon-transitions.md
├── .agents/skills/better-ui/icons.md
├── .agents/skills/better-ui/performance.md
├── .agents/skills/better-ui/surfaces.md
├── .agents/skills/emil-design-eng/SKILL.md
├── .agents/skills/product-social-images/SKILL.md
├── .agents/skills/the-nuclear-code-review/SKILL.md
├── .cursor/settings.json
├── .github/dependabot.yml
├── .github/workflows/ci.yml
├── .github/workflows/dependabot-auto-merge.yml
├── .lintstagedrc.js
├── LICENSE
├── client/components.json
├── client/eslint.config.js
├── client/jsconfig.json
├── client/package.json
├── client/posthog-setup-report.md
├── client/src/App.jsx
├── client/src/components/admin/AdminAnalyticsSection.jsx
├── client/src/components/admin/AdminBroadcastSection.jsx
├── client/src/components/admin/AdminHero.jsx
├── client/src/components/admin/AdminUsersSection.jsx
├── client/src/components/admin/ConfirmBroadcastModal.jsx
├── client/src/components/admin/CountUpNumber.jsx
├── client/src/components/admin/EmailComposerModal.jsx
├── client/src/components/admin/adminUtils.js
├── client/src/components/animate-ui/icons/activity.jsx
├── client/src/components/animate-ui/icons/clipboard-check.jsx
├── client/src/components/animate-ui/icons/disc-3.jsx
├── client/src/components/animate-ui/icons/hammer.jsx
├── client/src/components/animate-ui/icons/icon-context.js
├── client/src/components/animate-ui/icons/icon.jsx
├── client/src/components/animate-ui/icons/key.jsx
```

</details>

## Tests

```bash
vitest run
```

## License

Licensed under the **ISC** license.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:20232A,100:646CFF&height=100&section=footer" alt="" width="100%" />
