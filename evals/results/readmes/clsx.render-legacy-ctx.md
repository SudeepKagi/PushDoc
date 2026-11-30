<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# clsx

clsx builds class-name strings for JavaScript projects. It also provides a lite variant for string arguments.

![Last Commit](https://img.shields.io/github/last-commit/lukeed/clsx?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/lukeed/clsx?style=flat-square) ![License](https://img.shields.io/github/license/lukeed/clsx?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/lukeed/clsx/ci.yml?style=flat-square)

</div>

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Installation](#installation)
- [Usage](#usage)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Tests](#tests)
- [License](#license)

## Overview

clsx converts supported values into space-separated class-name strings, with a lite variant that accepts only strings. The package includes JavaScript implementations, TypeScript declarations, and tests for both utilities.

## Features

- Build a space-separated class-name string from truthy strings, numbers, objects, and recursively nested arrays (`src/index.js:4`)
- Join truthy string arguments while ignoring non-strings (`src/lite.js:1`)

## Tech Stack

| Layer                                     | Technologies                                                                                                    |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Language                                  | ![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black) |
| Provides types for the class-name utility | ![TypeScript declarations](https://img.shields.io/badge/TypeScript_declarations-444444?style=flat-square)       |
| Runs the test suite                       | ![uvu](https://img.shields.io/badge/uvu-444444?style=flat-square)                                               |

## Installation

```bash
git clone https://github.com/lukeed/clsx.git
cd clsx
node bin
```

## Usage

- `node bin` — documented at `package.json:42`
- `uvu -r esm test` — documented at `package.json:43`

## Architecture

Core and compatibility tests exercise the main class-name utility, while lite tests exercise the lite utility. Type declarations describe the package’s types.

```mermaid
flowchart LR
  src_index_js["Class name utility"]
  test_index_js["Core tests"]
  test_classnames_js["Compatibility tests"]
  test_lite_js["Lite tests"]
  src_lite_js["Lite utility"]
  test_index_js -->|"imports"| src_index_js
  test_classnames_js -->|"imports"| src_index_js
  test_lite_js -->|"imports"| src_lite_js
```

- `src_index_js` — `src/index.js`
- `test_index_js` — `test/index.js`
- `test_classnames_js` — `test/classnames.js`
- `test_lite_js` — `test/lite.js`
- `src_lite_js` — `src/lite.js`

## Project Structure

<details>
<summary>Directory layout (depth 2)</summary>

```
├── .github/FUNDING.yml
├── .github/workflows/ci.yml
├── bench/index.js
├── bench/package.json
├── clsx.d.ts
├── license
├── package.json
├── src/index.js
├── src/lite.js
├── test/classnames.js
├── test/index.js
├── test/lite.js
```

</details>

## Tests

```bash
uvu -r esm test
```

## License

Licensed under the **MIT** license.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=100&section=footer" alt="" width="100%" />
