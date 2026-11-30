<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# koa

Koa is a Node.js web application framework for building HTTP servers from application middleware.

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

Koa provides a framework for handling HTTP requests through application middleware. It composes middleware into request handlers and supplies request, response, and context objects. Its architecture separates application, request, response, and context modules, with helpers for query parameters, stream detection, and property selection.

## Features

- Create native HTTP servers from application middleware
- Compose middleware into request handlers
- Provide request and response context objects
- Support asynchronous local context storage
- Parse and serialize query parameters
- Handle errors and send HTTP error responses

## Tech Stack

| Layer                                  | Technologies                                                                                             |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Backend                                | ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) |
| Web application framework              | ![Koa](https://img.shields.io/badge/Koa-444444?style=flat-square)                                        |
| Middleware composition                 | ![koa-compose](https://img.shields.io/badge/koa--compose-444444?style=flat-square)                       |
| HTTP error creation                    | ![http-errors](https://img.shields.io/badge/http--errors-444444?style=flat-square)                       |
| Query string parsing and serialization | ![URLSearchParams](https://img.shields.io/badge/URLSearchParams-444444?style=flat-square)                |

## Installation

```bash
git clone https://github.com/koajs/koa.git
cd koa
npm install
```

## Usage

- `node --test` — defined in `package.json`
- `node tests/bench` — defined in `package.json`
- `standard` — defined in `package.json`
- `gen-esm-wrapper . ./dist/koa.mjs` — defined in `package.json`

## Architecture

The application uses request helpers, response helpers, the request context, stream detection, and property selection. Request helpers use search-parameter parsing and property selection; response helpers use stream detection and property selection.

```mermaid
flowchart LR
  lib_application_js["Application"]
  lib_request_js["Request Helpers"]
  lib_response_js["Response Helpers"]
  lib_only_js["Property Selection"]
  lib_context_js["Request Context"]
  lib_is_stream_js["Stream Detection"]
  lib_search_params_js["Search Parameters"]
  tests_utils["tests/utils"]
  lib_application_js -->|"imports"| lib_request_js
  lib_application_js -->|"imports"| lib_response_js
  lib_application_js -->|"imports"| lib_context_js
  lib_application_js -->|"imports"| lib_is_stream_js
  lib_application_js -->|"imports"| lib_only_js
  lib_request_js -->|"imports"| lib_search_params_js
  lib_request_js -->|"imports"| lib_only_js
  lib_response_js -->|"imports"| lib_is_stream_js
  lib_response_js -->|"imports"| lib_only_js
  tests_utils -->|"imports"| lib_application_js
```

- `lib_application_js` — `lib/application.js`
- `lib_request_js` — `lib/request.js`
- `lib_response_js` — `lib/response.js`
- `lib_only_js` — `lib/only.js`
- `lib_context_js` — `lib/context.js`
- `lib_is_stream_js` — `lib/is-stream.js`
- `lib_search_params_js` — `lib/search-params.js`
- `tests_utils` — `tests/utils`

## Configuration

<details>
<summary>Environment variables (1)</summary>

| Variable   | Default       | Description                                   |
| ---------- | ------------- | --------------------------------------------- |
| `NODE_ENV` | `development` | Provides the default application environment. |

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
