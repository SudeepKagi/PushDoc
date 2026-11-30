<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# clsx

clsx is a JavaScript library for building class-name strings from values. Use its main utility or its lite variant to compose class names.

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

clsx builds class-name strings from truthy strings, numbers, object keys, and nested arrays. Its lite variant joins truthy string arguments and ignores non-strings. The package provides these utilities as separate modules, with tests for each utility and compatibility tests for the main utility.

## Features

- Build class-name strings from truthy strings, numbers, object keys, and recursively nested arrays (`src/index.js:4`)
- Join truthy string arguments while ignoring non-string values (`src/lite.js:4`)

## Tech Stack

| Layer            | Technologies                                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------------------------------- |
| Language         | ![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black) |
| Test runner      | ![uvu](https://img.shields.io/badge/uvu-444444?style=flat-square)                                               |
| Build dependency | ![terser](https://img.shields.io/badge/terser-444444?style=flat-square)                                         |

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

The main utility in `src/index.js` is tested by `test/index.js` and `test/classnames.js`; the lite utility in `src/lite.js` is tested by `test/lite.js`. `package.json` contains the package configuration.

```mermaid
flowchart LR
  src_index_js["Main Class Utility"]
  test_classnames_js["Compatibility Tests"]
  test_index_js["Main Utility Tests"]
  test_lite_js["Lite Utility Tests"]
  src_lite_js["Lite Class Utility"]
  test_classnames_js -->|"imports"| src_index_js
  test_index_js -->|"imports"| src_index_js
  test_lite_js -->|"imports"| src_lite_js
```

- `src_index_js` — `src/index.js`
- `test_classnames_js` — `test/classnames.js`
- `test_index_js` — `test/index.js`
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
