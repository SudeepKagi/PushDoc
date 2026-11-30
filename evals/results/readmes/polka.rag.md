<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# polka

Polka is a Node.js HTTP server and routing framework for developers building HTTP applications.

![Last Commit](https://img.shields.io/github/last-commit/lukeed/polka?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/lukeed/polka?style=flat-square) ![License](https://img.shields.io/github/license/lukeed/polka?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/lukeed/polka/ci.yml?style=flat-square)

</div>

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Installation](#installation)
- [Usage](#usage)
- [API Reference](#api-reference)
- [Architecture](#architecture)
- [Configuration](#configuration)
- [Project Structure](#project-structure)
- [Tests](#tests)
- [License](#license)

## Overview

Polka creates an HTTP server with route and middleware support. The repository also includes helpers for typed and simple HTTP responses, plus a memoized request URL parser. Its test suite uses Tape.

## Features

- Create an HTTP server with route and middleware support
- Detect content types with a response helper
- Send simple HTTP responses with a helper
- Parse request URLs with memoization
- Mount sub-applications and middleware
- Run automated tests with Tape

## Tech Stack

| Layer                             | Technologies                                                                                             |
| --------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Backend                           | ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) |
| HTTP server and routing framework | ![Polka](https://img.shields.io/badge/Polka-444444?style=flat-square)                                    |
| Routing dependency                | ![trouter](https://img.shields.io/badge/trouter-444444?style=flat-square)                                |
| URL parsing dependency            | ![@polka/url](https://img.shields.io/badge/@polka/url-444444?style=flat-square)                          |
| Test framework                    | ![Tape](https://img.shields.io/badge/Tape-444444?style=flat-square)                                      |

## Installation

```bash
git clone https://github.com/lukeed/polka.git
cd polka
npm install
```

## Usage

- `npm test` — defined in `package.json`
- `lerna bootstrap` — defined in `package.json`
- `node index` — defined in `examples/async-json/package.json`
- `node index.js` — defined in `examples/with-nextjs/package.json`
- `next build` — defined in `examples/with-nextjs/package.json`

## API Reference

<details>
<summary>Endpoints (10)</summary>

| Method | Path         | Description                                 |
| ------ | ------------ | ------------------------------------------- |
| `GET`  | `/:type?`    | Fetches a selected Hacker News API feed.    |
| `POST` | `/graphql`   | Serves GraphQL requests through Apollo.     |
| `GET`  | `/graphiql`  | Serves the GraphiQL interface.              |
| `POST` | `/`          | Runs a GraphQL query from the request body. |
| `POST` | `/`          | Echoes parsed JSON request bodies.          |
| `GET`  | `/health`    | Returns a health-check response.            |
| `GET`  | `/subscribe` | Streams server-sent events.                 |
| `GET`  | `/`          | Returns the item collection.                |
| `POST` | `/`          | Creates an item.                            |
| `GET`  | `/:id`       | Returns an item by identifier.              |

</details>

## Architecture

The Tape test suite tests the Polka server.

```mermaid
flowchart LR
  tests_util["tests/util"]
  tests_send_type_js["tests/send-type.js"]
  tests_send_js["tests/send.js"]
  packages_polka["Polka server"]
  tests_polka_js["Test suite"]
  tests_url_js["tests/url.js"]
  bench_polka_js["bench/polka.js"]
  packages_send_type["Typed response helper"]
  packages_send["Response helper"]
  packages_url["URL parser"]
  bench_polka_js -->|"imports"| packages_polka
  tests_polka_js -->|"imports"| packages_polka
  tests_polka_js -->|"imports"| tests_util
  tests_send_type_js -->|"imports"| tests_util
  tests_send_type_js -->|"imports"| packages_send_type
  tests_send_js -->|"imports"| packages_send
  tests_send_js -->|"imports"| tests_util
  tests_url_js -->|"imports"| tests_util
  tests_url_js -->|"imports"| packages_url
```

- `tests_util` — `tests/util`
- `tests_send_type_js` — `tests/send-type.js`
- `tests_send_js` — `tests/send.js`
- `packages_polka` — `packages/polka`
- `tests_polka_js` — `tests/polka.js`
- `tests_url_js` — `tests/url.js`
- `bench_polka_js` — `bench/polka.js`
- `packages_send_type` — `packages/send-type`
- `packages_send` — `packages/send`
- `packages_url` — `packages/url`

## Configuration

<details>
<summary>Environment variables (4)</summary>

| Variable                 | Default | Description                         |
| ------------------------ | ------- | ----------------------------------- |
| `PORT`                   | `3000`  | HTTP server listen port.            |
| `NODE_ENV`               | —       | Selects the Next.js runtime mode.   |
| `RAZZLE_ASSETS_MANIFEST` | —       | Path to the Razzle assets manifest. |
| `RAZZLE_PUBLIC_DIR`      | —       | Public assets directory.            |

</details>

## Project Structure

<details>
<summary>Directory layout (depth 2)</summary>

```
├── .github/FUNDING.yml
├── .github/workflows/ci.yml
├── bench/express.js
├── bench/fastify.js
├── bench/native.js
├── bench/polka.js
├── examples/async-json/index.js
├── examples/async-json/package.json
├── examples/sub-app/index.js
├── examples/sub-app/package.json
├── examples/sub-app/users.js
├── examples/with-afterjs/package.json
├── examples/with-afterjs/src/About.js
├── examples/with-afterjs/src/Home.js
├── examples/with-afterjs/src/client.js
├── examples/with-afterjs/src/index.js
├── examples/with-afterjs/src/routes.js
├── examples/with-afterjs/src/server.js
├── examples/with-apollo/index.js
├── examples/with-apollo/package.json
├── examples/with-body-parser/index.js
├── examples/with-body-parser/package.json
├── examples/with-firebase-admin/api/index.js
├── examples/with-firebase-admin/api/items.js
├── examples/with-firebase-admin/api/services.js
├── examples/with-firebase-admin/client/index.js
├── examples/with-firebase-admin/client/package.json
├── examples/with-firebase-admin/client/tags/App.js
├── examples/with-firebase-admin/client/tags/Footer.js
├── examples/with-firebase-admin/client/tags/Item.js
├── examples/with-firebase-admin/client/tags/Login.js
├── examples/with-firebase-admin/client/tags/TodoMVC.js
├── examples/with-firebase-admin/client/utils/api.js
├── examples/with-firebase-admin/client/utils/local.js
├── examples/with-firebase-admin/index.js
├── examples/with-firebase-admin/package.json
├── examples/with-graphql/index.js
├── examples/with-graphql/package.json
├── examples/with-https/index.js
├── examples/with-https/package.json
```

</details>

## Tests

```bash
npm test
```

## License

Licensed under the **MIT** license.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=100&section=footer" alt="" width="100%" />
