<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:F7DF1E,100:339933&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# Polka

Polka is a small Node.js web server with route and middleware examples for building HTTP applications.

![Last Commit](https://img.shields.io/github/last-commit/lukeed/polka?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/lukeed/polka?style=flat-square) ![License](https://img.shields.io/github/license/lukeed/polka?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/lukeed/polka/ci.yml?style=flat-square)

</div>

## Contents

- [Overview](#overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Requirements](#requirements)
- [Installation](#installation)
- [Usage](#usage)
- [Configuration](#configuration)
- [Tests](#tests)
- [Project structure](#project-structure)
- [License](#license)

## Overview

The repository contains the Polka server package alongside response and URL helper packages. Its examples show how to register routes, mount middleware and sub-apps, and connect Polka to other Node.js libraries.

## Features

- 🛣️ Register routes with methods such as `get` and `post`
- 🧩 Add middleware and mount sub-applications with `use`
- 🔌 Integrate examples with GraphQL, static-file serving, Socket.IO, and other libraries
- 📦 Include response helpers and URL parsing as separate packages

## Tech Stack

| Layer   | Technologies                                                                                                                                                                                                             |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Backend | ![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black) ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) |
| Testing | ![Tape](https://img.shields.io/badge/Tape-444444?style=flat-square)                                                                                                                                                      |

## Requirements

- Node.js, to run the repository scripts and examples

## Installation

Install the repository dependencies from the root:

```bash
npm install
```

## Usage

Create a Polka app, register a route, and start listening. This follows the pattern used in `examples/sub-app/index.js`.

```javascript
const polka = require("polka");

polka()
  .get("/", (req, res) => {
    res.end(`Hello from ${req.method} ${req.url}`);
  })
  .listen(3000);
```

## Configuration

The examples read `PORT` from the environment and default to port `3000`.

| Variable | Default | Description                     |
| -------- | ------- | ------------------------------- |
| `PORT`   | `3000`  | Port used by the example server |

## Tests

Run the repository test script:

```bash
npm test
```

The root `test` script runs `tape` over `tests/*.js` and formats the output with `tap-spec`. Its `pretest` script runs `lerna bootstrap`.

## Project structure

| Path                  | Purpose                                                        |
| --------------------- | -------------------------------------------------------------- |
| `packages/polka/`     | Polka package                                                  |
| `packages/send/`      | `@polka/send` response helper                                  |
| `packages/send-type/` | `@polka/send-type` content-type response helper                |
| `packages/url/`       | `@polka/url` URL parser                                        |
| `examples/`           | Integration and usage examples                                 |
| `bench/`              | Benchmark scripts for Polka, Express, Fastify, and native HTTP |
| `tests/`              | Tests for Polka and its helper packages                        |
| `.github/workflows/`  | CI workflow                                                    |

## License

The Polka package declares the MIT license.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:F7DF1E,100:339933&height=100&section=footer" alt="" width="100%" />
