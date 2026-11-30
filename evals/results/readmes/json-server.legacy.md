<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:3178C6,100:339933&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# json-server

Serve a JSON file as a local REST API for prototyping and testing. Run it from the command line or use its app factory with a `lowdb` database.

![Last Commit](https://img.shields.io/github/last-commit/typicode/json-server?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/typicode/json-server?style=flat-square) ![License](https://img.shields.io/github/license/typicode/json-server?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/typicode/json-server/node.js.yml?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/typicode/json-server/publish.yml?style=flat-square)

</div>

## Table of contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Configuration](#configuration)
- [Usage](#usage)
- [API reference](#api-reference)
- [Project structure](#project-structure)
- [Tests](#tests)
- [License](#license)

## Features

- 📄 Load JSON and JSON5 files as a database
- 🔄 Watch the database file for changes outside production
- 🌐 Expose collection and item routes for reading and modifying data
- 🔎 Filter, sort, paginate, and embed related data in collection queries
- 🗂️ Serve files from `public` and additional static directories
- 🧩 Create an app with `createApp` and a `lowdb` database

## Tech Stack

| Layer   | Technologies                                                                                                                                                                                                             |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Backend | ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white) ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) |

## Architecture

The CLI reads and observes the data file, then passes the database to the app. The app uses a service to handle collection and item requests.

```mermaid
flowchart LR
  Cli["CLI"] --> Observer["Observer"]
  Observer --> Adapter["Normalized adapter"]
  Adapter --> Lowdb["lowdb file adapter"]
  Cli --> App["HTTP app"]
  App --> Service["Service"]
  Service --> Lowdb
```

- `Cli` — `src/bin.ts`
- `Observer` — `src/adapters/observer.ts`
- `Adapter` — `src/adapters/normalized-adapter.ts`
- `App` — `src/app.ts`
- `Service` — `src/service.ts`

## Prerequisites

- Node.js `>=22.12.0`

## Installation

Install the project dependencies:

```bash
npm install
```

Start the development server with the included fixture:

```bash
npm run dev
```

The development script runs `src/bin.ts` with `fixtures/db.json`.

## Configuration

| Variable   | Default     | Description                                                                   |
| ---------- | ----------- | ----------------------------------------------------------------------------- |
| `PORT`     | `3000`      | CLI server port                                                               |
| `HOST`     | `localhost` | Host used in CLI endpoint output                                              |
| `NODE_ENV` | —           | When set to `production`, disables file watching and enables template caching |

The CLI also accepts `--port` and `--host` options, which take precedence over `PORT` and `HOST`.

## Usage

Pass a JSON or JSON5 data file to the CLI. Collection names come from the file’s top-level keys.

```bash
npx json-server fixtures/db.json
```

Add static directories with `--static`; the CLI also serves `public` when that directory exists.

```bash
npx json-server fixtures/db.json --static ./assets
```

Query a collection or create a record with HTTP requests:

```bash
curl http://localhost:3000/posts
```

```bash
curl -X POST http://localhost:3000/posts \
  -H 'Content-Type: application/json' \
  -d '{"title":"Example"}'
```

## API reference

Routes use the collection names from the data file.

| Method   | Route        | Behavior                                                             |
| -------- | ------------ | -------------------------------------------------------------------- |
| `GET`    | `/:name`     | List records; supports filtering, sorting, pagination, and embedding |
| `GET`    | `/:name/:id` | Find a record by ID                                                  |
| `POST`   | `/:name`     | Create a record; the request body must be a JSON object              |
| `PUT`    | `/:name`     | Update a collection                                                  |
| `PUT`    | `/:name/:id` | Update a record by ID                                                |
| `PATCH`  | `/:name`     | Patch a collection                                                   |
| `PATCH`  | `/:name/:id` | Patch a record by ID                                                 |
| `DELETE` | `/:name/:id` | Delete a record by ID                                                |

Collection queries support these reserved parameters:

| Parameter   | Purpose                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------ |
| `_where`    | Provide a JSON filter object; when valid, it overrides filters from other query parameters |
| `_sort`     | Sort results                                                                               |
| `_page`     | Select a page                                                                              |
| `_per_page` | Set the page size                                                                          |
| `_embed`    | Embed related data                                                                         |

Other query parameters are parsed as filters. Invalid JSON in `_where` falls back to those query parameters.

## Project structure

| Path                                      | Purpose                                   |
| ----------------------------------------- | ----------------------------------------- |
| `.github/workflows/`                      | Node.js and publish workflows             |
| `fixtures/db.json`                        | Data file used by the development script  |
| `schema.json`                             | JSON schema distributed with the package  |
| `src/adapters/`                           | Database adapters and read/write observer |
| `src/app.ts`                              | HTTP app and route setup                  |
| `src/bin.ts`                              | CLI entry point                           |
| `src/service.ts`                          | Data service used by the app              |
| `src/*where*`, `src/paginate.ts`          | Filtering and pagination utilities        |
| `src/*.test.ts`, `src/adapters/*.test.ts` | Test files                                |
| `package.json`                            | Package metadata and scripts              |
| `tsconfig.json`                           | TypeScript compiler configuration         |

## Tests

Run the test suite with Node’s test runner:

```bash
npm test
```

## License

MIT

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:3178C6,100:339933&height=100&section=footer" alt="" width="100%" />
