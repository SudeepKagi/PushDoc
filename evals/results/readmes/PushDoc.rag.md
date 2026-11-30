<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:20232A,100:646CFF&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# PushDoc

PushDoc is a React web app with landing, login, dashboard, profile, logs, and admin views. It is for users and administrators of the application.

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
- [Project Structure](#project-structure)
- [License](#license)

## Overview

PushDoc provides views for authentication, account management, logs, and administration. Its frontend uses React and Vite, with an Express server and Convex backend. The client bootstrap initializes the app and renders its routes.

## Features

- Provides landing, login, OAuth, dashboard, profile, logs, and admin views
- Initializes PostHog when a valid project token is configured
- Wraps the app in authentication and Convex providers

## Tech Stack

| Layer                          | Technologies                                                                                                                                                                                    |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend                       | ![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB) ![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white) |
| Backend                        | ![Express](https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white)                                                                                          |
| Backend and client integration | ![Convex](https://img.shields.io/badge/Convex-444444?style=flat-square)                                                                                                                         |

## Architecture

The client bootstrap renders the React app routes. The repository also includes an Express server and a Convex backend.

```mermaid
flowchart LR
  app["React app routes"]
  main["Client bootstrap"]
  server["Express server"]
  convex["Convex backend"]
  main -->|"renders"| app
  app -->|"bootstrapped by"| main
```

- `app` — `client/src/App.jsx`
- `main` — `client/src/main.jsx`
- `server` — `server/src/index.js`
- `convex` — `convex-server/convex`

## Installation

```bash
git clone https://github.com/SudeepKagi/PushDoc.git
cd PushDoc
pnpm install
```

## Configuration

<details>
<summary>Environment variables (3)</summary>

| Variable                            | Default                    | Description           |
| ----------------------------------- | -------------------------- | --------------------- |
| `VITE_CONVEX_URL`                   | —                          | Convex deployment URL |
| `VITE_PUBLIC_POSTHOG_PROJECT_TOKEN` | —                          | PostHog project token |
| `VITE_PUBLIC_POSTHOG_HOST`          | `https://us.i.posthog.com` | PostHog API host      |

</details>

## Usage

- `pnpm dev` — defined in `package.json`
- `pnpm --filter client dev` — defined in `package.json`
- `node src/index.js` — defined in `server/package.json`
- `pnpm --filter convex-server exec convex dev` — defined in `package.json`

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

## License

Licensed under the **ISC** license.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:20232A,100:646CFF&height=100&section=footer" alt="" width="100%" />
