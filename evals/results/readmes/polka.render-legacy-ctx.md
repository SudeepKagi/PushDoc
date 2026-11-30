<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# polka

Polka is a composable micro web server for Node.js applications. It routes HTTP requests and supports middleware and mounted sub-applications.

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

Polka provides a small HTTP server layer for handling routed requests in Node.js. It extends a router superclass, supports global and path-prefixed middleware, and can mount other Polka applications. Its server parses request URLs with @polka/url, and Tape tests cover the server.

## Features

- Route HTTP requests through a router superclass
- Mount middleware globally or on path prefixes
- Mount Polka applications as sub-apps
- Create or accept an HTTP server and start listening
- Parse request query strings into req.query
- Configure error and unmatched-route handlers

## Tech Stack

| Layer                       | Technologies                                                                                             |
| --------------------------- | -------------------------------------------------------------------------------------------------------- |
| Backend                     | ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) |
| Composable micro web server | ![Polka](https://img.shields.io/badge/Polka-444444?style=flat-square)                                    |
| Routing dependency          | ![trouter](https://img.shields.io/badge/trouter-444444?style=flat-square)                                |
| Request URL parser          | ![@polka/url](https://img.shields.io/badge/@polka/url-444444?style=flat-square)                          |
| Test framework              | ![Tape](https://img.shields.io/badge/Tape-444444?style=flat-square)                                      |

## Installation

```bash
git clone https://github.com/lukeed/polka.git
cd polka
npm install
```

## Usage

- `tape tests/*.js | tap-spec` — defined in `package.json`
- `lerna bootstrap` — defined in `package.json`
- `cp readme.md packages/polka/.` — defined in `package.json`

## API Reference

<details>
<summary>Endpoints (8)</summary>

| Method | Path         | Description                     |
| ------ | ------------ | ------------------------------- |
| `GET`  | `/:type?`    | Fetches JSON data by type       |
| `GET`  | `/`          | Replies to root requests        |
| `GET`  | `/about`     | Replies to about requests       |
| `POST` | `/graphql`   | Serves GraphQL queries          |
| `GET`  | `/graphiql`  | Serves GraphiQL                 |
| `POST` | `/`          | Echoes parsed JSON request data |
| `GET`  | `/health`    | Returns health status           |
| `GET`  | `/subscribe` | Streams server-sent events      |

</details>

## Architecture

Polka parses request URLs with the URL Parser. The Test Suite tests Polka; the diagram also includes Send Type and Send Helper without showing connections to them.

```mermaid
flowchart LR
  polka["Polka Server"]
  sendtype["Send Type"]
  send["Send Helper"]
  url["URL Parser"]
  tests["Test Suite"]
  polka -->|"parses URLs"| url
  polka -->|"tested by"| tests
```

- `polka` — `packages/polka/index.js`
- `sendtype` — `packages/send-type/index.js`
- `send` — `packages/send/index.js`
- `url` — `packages/url/index.js`
- `tests` — `tests/polka.js`

## Configuration

<details>
<summary>Environment variables (4)</summary>

| Variable                 | Default | Description                                |
| ------------------------ | ------- | ------------------------------------------ |
| `PORT`                   | `3000`  | Server listening port in examples          |
| `NODE_ENV`               | —       | Selects production or development mode     |
| `RAZZLE_ASSETS_MANIFEST` | —       | Path to the Razzle assets manifest         |
| `RAZZLE_PUBLIC_DIR`      | —       | Directory for serving Razzle public assets |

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
tape tests/*.js | tap-spec
```

## License

Licensed under the **MIT** license.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=100&section=footer" alt="" width="100%" />
