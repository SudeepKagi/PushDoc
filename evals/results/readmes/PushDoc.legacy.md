<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:F7DF1E,100:20232A&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# PushDoc

PushDoc provides a web app for managing repositories, viewing logs, and accessing admin tools, backed by an Express server and Convex client integration.

![Last Commit](https://img.shields.io/github/last-commit/SudeepKagi/PushDoc?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/SudeepKagi/PushDoc?style=flat-square) ![License](https://img.shields.io/github/license/SudeepKagi/PushDoc?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/SudeepKagi/PushDoc/ci.yml?style=flat-square)

</div>

## Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Requirements](#requirements)
- [Installation](#installation)
- [Configuration](#configuration)
- [Usage](#usage)
- [Project structure](#project-structure)
- [Tests](#tests)

## Features

- 🧭 Route users through landing, login, OAuth verification, home, profile, logs, and admin pages
- 🔐 Provide authentication context and protected dashboard navigation
- 🗂️ Organize repository controls and cleanup-related UI
- 🛠️ Expose server routes for authentication, GitHub, and email
- 🧹 Queue stale-log cleanup and recover interrupted cleanup logs during server startup
- 📊 Include admin sections for analytics, broadcasts, and user management

## Tech Stack

| Layer             | Technologies                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Frontend          | ![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black) ![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB) ![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white) ![Tailwind_CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white) |
| Backend           | ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) ![Express](https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white) ![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=flat-square&logo=mongodb&logoColor=white) ![Redis](https://img.shields.io/badge/Redis-DC382D?style=flat-square&logo=redis&logoColor=white)              |
| Data and services | ![Convex](https://img.shields.io/badge/Convex-444444?style=flat-square)                                                                                                                                                                                                                                                                                                                                                              |

## Requirements

- Node.js `>=20`
- pnpm `10.20.0` as specified by the root package manager field

## Installation

Install the workspace dependencies from the repository root:

```bash
pnpm install
```

The client and server have separate development commands. Start them together using the root development script:

```bash
pnpm dev
```

To run the Convex development command separately:

```bash
pnpm dev:convex
```

## Configuration

The client reads these values through Vite. The server reads `PORT` and `FRONTEND_URL`; `PORT` defaults to `3000`, and `FRONTEND_URL` is included in the allowed CORS origins when set.

| Variable                            | Default                    | Description                                                             |
| ----------------------------------- | -------------------------- | ----------------------------------------------------------------------- |
| `VITE_CONVEX_URL`                   | Not set in source          | URL used to create the client’s Convex connection                       |
| `VITE_PUBLIC_POSTHOG_PROJECT_TOKEN` | Not set in source          | Enables PostHog initialization when it passes the client’s token checks |
| `VITE_PUBLIC_POSTHOG_HOST`          | `https://us.i.posthog.com` | PostHog API host                                                        |
| `PORT`                              | `3000`                     | Port used by the Express server                                         |
| `FRONTEND_URL`                      | Not set in source          | Optional additional allowed CORS origin                                 |

## Usage

Start both the client and server in development mode from the repository root:

```bash
pnpm dev
```

Run individual workspace tasks from the root:

```bash
pnpm dev:client
pnpm dev:server
pnpm build:client
pnpm lint
pnpm typecheck
```

The server also provides admin account management scripts. Run them from the `server` workspace:

```bash
pnpm --filter server run admin:grant
pnpm --filter server run admin:revoke
pnpm --filter server run admin:list
```

## Project structure

```text
.
├── .agents/          # Agent skill definitions
├── .cursor/          # Cursor settings
├── .github/          # CI and Dependabot workflows
├── client/           # React and Vite web application
├── convex-server/    # Convex functions and configuration
├── server/           # Express server, routes, and services
├── LICENSE           # Repository license file
├── package.json      # Root workspace scripts and package manager
└── commitlint.config.js # Commit message lint configuration
```

## Tests

Run the server test suite from the repository root:

```bash
pnpm --filter server test
```

The root `test` script runs test scripts across workspaces where they are defined.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:F7DF1E,100:20232A&height=100&section=footer" alt="" width="100%" />
