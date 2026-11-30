<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:3178C6,100:339933&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# json-server

json-server provides a JSON-backed API for developers who want to serve and query data from JSON or JSON5 files.

![Last Commit](https://img.shields.io/github/last-commit/typicode/json-server?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/typicode/json-server?style=flat-square) ![License](https://img.shields.io/github/license/typicode/json-server?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/typicode/json-server/node.js.yml?style=flat-square)

</div>

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Installation](#installation)
- [Configuration](#configuration)
- [API Reference](#api-reference)
- [Usage](#usage)
- [Project Structure](#project-structure)
- [Tests](#tests)
- [License](#license)

## Overview

The CLI reads a JSON or JSON5 file as its database source and creates an HTTP application backed by a normalized adapter. The resource service supports collection queries, while the app handles requests and serves static files with CORS configured.

## Features

- Read JSON and JSON5 files as the database source (`src/bin.ts:127`)
- Watch the database file for changes outside production mode (`src/bin.ts:186`)
- Filter, sort, and paginate collection results (`src/service.ts:133`)
- Embed related resources in results (`src/service.ts:128`)
- Convert numeric IDs to strings and assign missing IDs when reading data (`src/adapters/normalized-adapter.ts:27`)
- Serve static files and configure CORS (`src/app.ts:101`)

## Tech Stack

| Layer                      | Technologies                                                                                                    |
| -------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Language                   | ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white) |
| Backend                    | ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white)        |
| HTTP application framework | ![@tinyhttp/app](https://img.shields.io/badge/@tinyhttp/app-444444?style=flat-square)                           |
| JSON-backed data storage   | ![lowdb](https://img.shields.io/badge/lowdb-444444?style=flat-square)                                           |

## Architecture

The CLI creates the HTTP application, configures the normalized adapter, and wraps it with a database observer. The app parses filters and dispatches operations to the resource service, which uses the where matcher and pagination utility to process results.

```mermaid
flowchart LR
  src_service_ts["Resource service"]
  src_adapters["Database observer"]
  src_app_ts["HTTP application"]
  src_bin_ts["CLI entry"]
  src_parse_where_ts["Where parser"]
  src_matches_where_ts["Where matcher"]
  src_random_id_ts["Random ID utility"]
  src_app_test_ts["src/app.test.ts"]
  src_where_operators_ts["src/where-operators.ts"]
  src_paginate_ts["Pagination utility"]
  src_matches_where_test_t["src/matches-where.test.ts"]
  src_paginate_test_ts["src/paginate.test.ts"]
  src_adapters -->|"imports"| src_random_id_ts
  src_adapters -->|"imports"| src_service_ts
  src_app_test_ts -->|"imports"| src_app_ts
  src_app_test_ts -->|"imports"| src_service_ts
  src_app_ts -->|"imports"| src_parse_where_ts
  src_app_ts -->|"imports"| src_service_ts
  src_bin_ts -->|"imports"| src_adapters
  src_bin_ts -->|"imports"| src_app_ts
  src_bin_ts -->|"imports"| src_service_ts
  src_matches_where_test_t -->|"imports"| src_matches_where_ts
  src_matches_where_ts -->|"imports"| src_where_operators_ts
  src_paginate_test_ts -->|"imports"| src_paginate_ts
  src_parse_where_ts -->|"imports"| src_where_operators_ts
  src_service_ts -->|"imports"| src_matches_where_ts
  src_service_ts -->|"imports"| src_paginate_ts
  src_service_ts -->|"imports"| src_random_id_ts
```

- `src_service_ts` — `src/service.ts`
- `src_adapters` — `src/adapters`
- `src_app_ts` — `src/app.ts`
- `src_bin_ts` — `src/bin.ts`
- `src_parse_where_ts` — `src/parse-where.ts`
- `src_matches_where_ts` — `src/matches-where.ts`
- `src_random_id_ts` — `src/random-id.ts`
- `src_app_test_ts` — `src/app.test.ts`
- `src_where_operators_ts` — `src/where-operators.ts`
- `src_paginate_ts` — `src/paginate.ts`
- `src_matches_where_test_t` — `src/matches-where.test.ts`
- `src_paginate_test_ts` — `src/paginate.test.ts`

## Installation

```bash
git clone https://github.com/typicode/json-server.git
cd json-server
node --watch --experimental-strip-types src/bin.ts fixtures/db.json
```

## Configuration

> [!NOTE]
> Environment variables listed below appear in repository source files or example env templates.

<details>
<summary>Environment variables (3)</summary>

| Variable   | Default     | Description                        |
| ---------- | ----------- | ---------------------------------- |
| `NODE_ENV` | —           | Controls production-mode behavior. |
| `PORT`     | `3000`      | Sets the server port.              |
| `HOST`     | `localhost` | Sets the server host.              |

</details>

## API Reference

<details>
<summary>Endpoints (10)</summary>

| Method    | Path         | Description                                                                 |
| --------- | ------------ | --------------------------------------------------------------------------- |
| `OPTIONS` | `*`          | Handles CORS preflight requests.                                            |
| `GET`     | `/`          | Renders the index page with database data.                                  |
| `GET`     | `/:name`     | Lists a resource, supporting filtering, sorting, pagination, and embedding. |
| `GET`     | `/:name/:id` | Retrieves a resource item by ID.                                            |
| `POST`    | `/:name`     | Creates a resource item.                                                    |
| `PUT`     | `/:name`     | Replaces a resource object.                                                 |
| `PUT`     | `/:name/:id` | Replaces a resource item by ID.                                             |
| `PATCH`   | `/:name`     | Updates a resource object.                                                  |
| `PATCH`   | `/:name/:id` | Updates a resource item by ID.                                              |
| `DELETE`  | `/:name/:id` | Deletes a resource item by ID.                                              |

</details>

## Usage

- `node --watch --experimental-strip-types src/bin.ts fixtures/db.json` — documented at `package.json:36`
- `json-server` — documented at `package.json:26`
- `node --experimental-strip-types --test src/*.test.ts` — documented at `package.json:40`

## Project Structure

<details>
<summary>Directory layout (depth 2)</summary>

```
├── .github/FUNDING.yml
├── .github/workflows/node.js.yml
├── .github/workflows/publish.yml
├── .oxfmtrc.json
├── LICENSE
├── fixtures/db.json
├── package.json
├── schema.json
├── src/adapters/normalized-adapter.test.ts
├── src/adapters/normalized-adapter.ts
├── src/adapters/observer.ts
├── src/app.test.ts
├── src/app.ts
├── src/bin.ts
├── src/matches-where.test.ts
├── src/matches-where.ts
├── src/paginate.test.ts
├── src/paginate.ts
├── src/parse-where.test.ts
├── src/parse-where.ts
├── src/random-id.ts
├── src/service.test.ts
├── src/service.ts
├── src/where-operators.ts
├── tsconfig.json
```

</details>

## Tests

```bash
node --experimental-strip-types --test src/*.test.ts
```

## License

Licensed under the **MIT** license.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:3178C6,100:339933&height=100&section=footer" alt="" width="100%" />
