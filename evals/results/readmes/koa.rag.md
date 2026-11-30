<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# koa

Koa is a Node.js web application framework for building applications with composed middleware and HTTP servers.

![Last Commit](https://img.shields.io/github/last-commit/koajs/koa?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/koajs/koa?style=flat-square) ![License](https://img.shields.io/github/license/koajs/koa?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/koajs/koa/node.js.yml?style=flat-square)

</div>

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Installation](#installation)
- [Usage](#usage)
- [Architecture](#architecture)
- [Configuration](#configuration)
- [Project Structure](#project-structure)
- [Tests](#tests)
- [License](#license)

## Overview

Koa provides an application class that composes middleware and creates HTTP servers. Its application, request, response, and context modules work with helper modules for stream detection, property filtering, and query parsing.

## Features

- Export the Koa application class from `lib/application.js`
- Compose middleware and create HTTP servers
- Provide request, response, and context modules
- Benchmark application, request, response, and query parsing

## Tech Stack

| Layer                     | Technologies                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------------- |
| Backend                   | ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) |
| Web application framework | ![Koa](https://img.shields.io/badge/Koa-444444?style=flat-square)                                        |
| Middleware composition    | ![koa-compose](https://img.shields.io/badge/koa--compose-444444?style=flat-square)                       |
| Unit and benchmark tests  | ![Node.js test runner](https://img.shields.io/badge/Node.js_test_runner-444444?style=flat-square)        |
| Benchmark measurements    | ![tinybench](https://img.shields.io/badge/tinybench-444444?style=flat-square)                            |

## Installation

```bash
git clone https://github.com/koajs/koa.git
cd koa
npm install
```

## Usage

- `node tests/bench` — defined in `package.json`
- `node --test` — defined in `package.json`
- `c8 --reporter=lcov --reporter=text-summary npm test --` — defined in `package.json`
- `standard` — defined in `package.json`
- `standard --fix` — defined in `package.json`

## Architecture

The application uses the request, response, and context modules, along with stream detection and property filtering. Request handling uses query parsing and property filtering, while response handling uses stream detection and property filtering.

```mermaid
flowchart LR
  tests_utils["tests/utils"]
  tests_unit["tests/unit"]
  lib_application_js["Application framework"]
  lib_request_js["Request handling"]
  lib_response_js["Response handling"]
  tests_bench["tests/bench"]
  lib_context_js["Request context"]
  lib_only_js["Property filtering"]
  lib_is_stream_js["Stream detection"]
  lib_search_params_js["Query parsing"]
  lib_application_js -->|"imports"| lib_request_js
  lib_application_js -->|"imports"| lib_response_js
  lib_application_js -->|"imports"| lib_context_js
  lib_application_js -->|"imports"| lib_is_stream_js
  lib_application_js -->|"imports"| lib_only_js
  lib_request_js -->|"imports"| lib_search_params_js
  lib_request_js -->|"imports"| lib_only_js
  lib_response_js -->|"imports"| lib_is_stream_js
  lib_response_js -->|"imports"| lib_only_js
  tests_bench -->|"imports"| tests_utils
  tests_unit -->|"imports"| tests_utils
  tests_unit -->|"imports"| lib_context_js
  tests_unit -->|"imports"| lib_search_params_js
  tests_utils -->|"imports"| lib_application_js
  tests_utils -->|"imports"| tests_bench
```

- `tests_utils` — `tests/utils`
- `tests_unit` — `tests/unit`
- `lib_application_js` — `lib/application.js`
- `lib_request_js` — `lib/request.js`
- `lib_response_js` — `lib/response.js`
- `tests_bench` — `tests/bench`
- `lib_context_js` — `lib/context.js`
- `lib_only_js` — `lib/only.js`
- `lib_is_stream_js` — `lib/is-stream.js`
- `lib_search_params_js` — `lib/search-params.js`

## Configuration

<details>
<summary>Environment variables (2)</summary>

| Variable            | Default | Description                                            |
| ------------------- | ------- | ------------------------------------------------------ |
| `GITHUB_ACTIONS`    | —       | Determines whether benchmark settings use CI profiles. |
| `GITHUB_EVENT_NAME` | —       | Selects pull-request benchmark settings.               |

</details>

## Project Structure

<details>
<summary>Directory layout (depth 2)</summary>

```
├── .codecov.yml
├── .github/FUNDING.yml
├── .github/dependabot.yml
├── .github/workflows/node.js.yml
├── .github/workflows/npm-publish.yml
├── CODE_OF_CONDUCT.md
├── History.md
├── LICENSE
├── docs/api/context.md
├── docs/api/index.md
├── docs/api/request.md
├── docs/api/response.md
├── docs/error-handling.md
├── docs/faq.md
├── docs/guide.md
├── docs/koa-vs-express.md
├── docs/migration-v1-to-v2.md
├── docs/migration-v2-to-v3.md
├── docs/troubleshooting.md
├── lib/application.js
├── lib/context.js
├── lib/is-stream.js
├── lib/only.js
├── lib/request.js
├── lib/response.js
├── lib/search-params.js
├── package.json
├── tests/bench/application/index.js
├── tests/bench/application/index.json
├── tests/bench/constants.js
├── tests/bench/index.js
├── tests/bench/index.json
├── tests/bench/index.schema.json
├── tests/bench/index.test.js
├── tests/bench/request/index.js
├── tests/bench/request/index.json
├── tests/bench/response/index.js
├── tests/bench/response/index.json
├── tests/bench/search-params/index.js
├── tests/bench/search-params/index.json
```

</details>

## Tests

```bash
node --test
```

## License

Licensed under the **MIT** license.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=100&section=footer" alt="" width="100%" />
