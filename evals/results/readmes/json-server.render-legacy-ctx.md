<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:3178C6,100:339933&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# json-server

json-server exposes a JSON database as REST-style resource routes. It is for developers who need an HTTP API backed by JSON or JSON5 files.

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
- [License](#license)

## Overview

The service provides REST-style access to database collections and supports collection filters, sorting, pagination, and embedding. Its TypeScript implementation runs on Node.js, with an HTTP application, a lowdb-backed JSON database, and Eta-rendered index pages. The CLI reads JSON and JSON5 database files and normalizes resource IDs.

## Features

- Expose database collections through REST-style resource routes (`src/app.ts:123`)
- List collections with filters, sorting, pagination, and embedding (`src/app.ts:125`)
- Read JSON and JSON5 database files and normalize resource IDs (`src/bin.ts:129`)
- Convert numeric IDs to strings and assign missing IDs (`src/adapters/normalized-adapter.ts:27`)
- Nullify foreign keys or delete dependent resources when deleting resources (`src/service.test.ts:161`)
- Serve built-in and optionally configured static files (`src/app.ts:102`)

## Tech Stack

| Layer                         | Technologies                                                                                                    |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Language                      | ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white) |
| Backend                       | ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white)        |
| HTTP application framework    | ![@tinyhttp/app](https://img.shields.io/badge/@tinyhttp/app-444444?style=flat-square)                           |
| JSON database storage         | ![lowdb](https://img.shields.io/badge/lowdb-444444?style=flat-square)                                           |
| Index page template rendering | ![Eta](https://img.shields.io/badge/Eta-444444?style=flat-square)                                               |

## Architecture

The CLI reads the database file, uses the normalized adapter and database observer, and starts the HTTP application. The adapter uses the random ID generator, while the application parses filters through the where parser and handles requests through the resource service.

```mermaid
flowchart LR
  src_app_ts["HTTP application"]
  src_adapters["Database observer"]
  src_bin_ts["CLI entry point"]
  src_parse_where_ts["Where parser"]
  src_random_id_ts["Random ID generator"]
  src_app_test_ts["src/app.test.ts"]
  src_matches_where_test_t["src/matches-where.test.ts"]
  src_matches_where_ts["src/matches-where.ts"]
  src_paginate_test_ts["src/paginate.test.ts"]
  src_paginate_ts["src/paginate.ts"]
  src_parse_where_test_ts["src/parse-where.test.ts"]
  src_app_ts -->|"imports"| src_parse_where_ts
  src_adapters -->|"imports"| src_random_id_ts
  src_app_test_ts -->|"imports"| src_app_ts
  src_bin_ts -->|"imports"| src_adapters
  src_bin_ts -->|"imports"| src_app_ts
  src_matches_where_test_t -->|"imports"| src_matches_where_ts
  src_paginate_test_ts -->|"imports"| src_paginate_ts
  src_parse_where_test_ts -->|"imports"| src_parse_where_ts
```

- `src_app_ts` — `src/app.ts`
- `src_adapters` — `src/adapters`
- `src_bin_ts` — `src/bin.ts`
- `src_parse_where_ts` — `src/parse-where.ts`
- `src_random_id_ts` — `src/random-id.ts`
- `src_app_test_ts` — `src/app.test.ts`
- `src_matches_where_test_t` — `src/matches-where.test.ts`
- `src_matches_where_ts` — `src/matches-where.ts`
- `src_paginate_test_ts` — `src/paginate.test.ts`
- `src_paginate_ts` — `src/paginate.ts`
- `src_parse_where_test_ts` — `src/parse-where.test.ts`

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

| Variable   | Default     | Description                                                                 |
| ---------- | ----------- | --------------------------------------------------------------------------- |
| `NODE_ENV` | —           | Controls production behavior, including template caching and file watching. |
| `PORT`     | `3000`      | Sets the CLI server port.                                                   |
| `HOST`     | `localhost` | Sets the CLI server host.                                                   |

</details>

## API Reference

<details>
<summary>Endpoints (10)</summary>

| Method    | Path         | Description                                                                        |
| --------- | ------------ | ---------------------------------------------------------------------------------- |
| `OPTIONS` | `*`          | Handles CORS preflight requests.                                                   |
| `GET`     | `/`          | Renders the index page using database data.                                        |
| `GET`     | `/:name`     | Lists a named resource with filtering, sorting, pagination, and embedding options. |
| `GET`     | `/:name/:id` | Retrieves a named resource item by ID.                                             |
| `POST`    | `/:name`     | Creates an item in a named resource.                                               |
| `PUT`     | `/:name`     | Replaces a named resource.                                                         |
| `PUT`     | `/:name/:id` | Replaces a resource item by ID.                                                    |
| `PATCH`   | `/:name`     | Patches a named resource.                                                          |
| `PATCH`   | `/:name/:id` | Patches a resource item by ID.                                                     |
| `DELETE`  | `/:name/:id` | Deletes a resource item by ID, optionally handling dependent resources.            |

</details>

## Usage

- `node --watch --experimental-strip-types src/bin.ts fixtures/db.json` — documented at `package.json:36`
- `json-server <file>` — documented at `src/bin.ts:22`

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

## License

Licensed under the **MIT** license.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:3178C6,100:339933&height=100&section=footer" alt="" width="100%" />
