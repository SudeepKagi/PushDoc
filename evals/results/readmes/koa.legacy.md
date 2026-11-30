<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:F7DF1E,100:339933&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# Koa

Koa is a web application framework for Node.js. Build HTTP applications by composing middleware around a request context.

![Last Commit](https://img.shields.io/github/last-commit/koajs/koa?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/koajs/koa?style=flat-square) ![License](https://img.shields.io/github/license/koajs/koa?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/koajs/koa/node.js.yml?style=flat-square)

</div>

## Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Requirements](#requirements)
- [Installation](#installation)
- [Usage](#usage)
- [API Reference](#api-reference)
- [Project Structure](#project-structure)
- [Tests](#tests)
- [License](#license)

## Features

- 🧩 Compose middleware to handle HTTP requests
- 📦 Create a request context with Koa request and response objects
- 🌐 Start a Node.js HTTP server with `app.listen()`
- ⚙️ Configure proxy handling, signed cookie keys, and optional async-local context storage

## Tech Stack

| Layer   | Technologies                                                                                                                                                                                                             |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Backend | ![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black) ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) |

## Architecture

```mermaid
flowchart LR
  Client["HTTP client"] -->|"sends request"| Server["Node.js HTTP server"]
  Server -->|"runs callback"| App["Koa application"]
  App -->|"composes and runs"| Middleware["Middleware"]
  App -->|"creates"| Context["Request context"]
  Middleware -->|"reads and updates"| Context
  Context -->|"contains"| Request["Koa request"]
  Context -->|"contains"| Response["Koa response"]
  Response -->|"sends response"| Client
```

- `App` — `lib/application.js`
- `Middleware` — registered through `Application.use()` in `lib/application.js`
- `Context` — `lib/context.js`
- `Request` — `lib/request.js`
- `Response` — `lib/response.js`

## Requirements

- Node.js 18 or later

## Installation

Install Koa from npm:

```bash
npm install koa
```

## Usage

Create an application, register middleware, and listen for HTTP requests:

```javascript
const Koa = require("koa");

const app = new Koa();

app.use((ctx) => {
  ctx.body = "Hello World";
});

app.listen(3000);
```

## API Reference

| Member                | Description                                                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `new Koa(options)`    | Create an application. Options include `env`, `keys`, `proxy`, `subdomainOffset`, `proxyIpHeader`, `maxIpsCount`, `compose`, and `asyncLocalStorage` |
| `app.use(fn)`         | Register middleware; returns the application                                                                                                         |
| `app.callback()`      | Return a request handler callback for a Node.js HTTP server                                                                                          |
| `app.listen(...args)` | Create an HTTP server with the application callback and pass the arguments to `server.listen()`                                                      |
| `app.context`         | Context prototype used to create request contexts                                                                                                    |
| `app.request`         | Request prototype used by the application                                                                                                            |
| `app.response`        | Response prototype used by the application                                                                                                           |

## Project Structure

| Path                 | Purpose                                                               |
| -------------------- | --------------------------------------------------------------------- |
| `lib/`               | Application, context, request, response, and supporting modules       |
| `docs/`              | API documentation, guides, migration notes, and troubleshooting       |
| `tests/unit/`        | Unit tests for application, context, request, response, and utilities |
| `tests/bench/`       | Benchmark workloads and benchmark runner                              |
| `.github/workflows/` | Node.js and npm publish workflows                                     |
| `package.json`       | Package metadata, exports, scripts, and dependencies                  |
| `History.md`         | Release history                                                       |

## Tests

Run the unit test suite:

```bash
npm test
```

Run lint checks:

```bash
npm run lint
```

Run benchmarks:

```bash
npm run bench
```

## License

Koa is licensed under the MIT license. See [`LICENSE`](LICENSE).

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:F7DF1E,100:339933&height=100&section=footer" alt="" width="100%" />
