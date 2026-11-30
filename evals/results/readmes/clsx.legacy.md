<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:F7DF1E,100:339933&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# clsx

A small JavaScript utility for building `className` strings from strings, numbers, arrays, and objects. Use `clsx` for conditional class names, or `clsx/lite` when you only need string inputs.

![Last Commit](https://img.shields.io/github/last-commit/lukeed/clsx?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/lukeed/clsx?style=flat-square) ![License](https://img.shields.io/github/license/lukeed/clsx?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/lukeed/clsx/ci.yml?style=flat-square)

</div>

## Features

- 🧩 Combine strings and numbers into a space-separated class string
- 🔀 Include object keys whose values are truthy
- 🪆 Flatten nested arrays of class values
- 🎯 Use `clsx/lite` to join string arguments while ignoring non-strings
- 📦 Import default or named `clsx` exports, with TypeScript declarations

## Tech Stack

| Layer   | Technologies                                                                                                                                                                                                             |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Runtime | ![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black) ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) |
| Types   | ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)                                                                                                          |
| Testing | ![uvu](https://img.shields.io/badge/uvu-444444?style=flat-square)                                                                                                                                                        |

## Requirements

- Node.js `>=6`

## Installation

Install the project dependencies from the repository root:

```bash
npm install
```

## Usage

Import the default export to combine conditional class values:

```javascript
import clsx from "clsx";

clsx("foo", { bar: true, baz: false }, ["qux"]);
// 'foo bar qux'
```

The main function also has a named `clsx` export. The `clsx/lite` entry accepts strings and ignores other input types:

```javascript
import clsx from "clsx/lite";

clsx("foo", "", "bar");
// 'foo bar'
```

## API

### `clsx(...inputs)`

Returns a string formed from the supplied class values.

| Input            | Behavior                             |
| ---------------- | ------------------------------------ |
| String or number | Adds its value when truthy           |
| Object           | Adds keys with truthy values         |
| Array            | Recursively processes truthy entries |
| Other values     | Ignored                              |

### `clsx/lite`

Accepts variadic arguments and joins only those that are strings. Numbers, objects, arrays, functions, and other non-string values are ignored.

## Project structure

```text
.
├── .github/
│   └── workflows/ci.yml   # CI workflow
├── bench/                 # Benchmark entry point and dependencies
├── clsx.d.ts              # TypeScript declarations
├── package.json           # Package metadata and scripts
├── src/                   # Main and lite implementations
└── test/                  # Main, lite, and compatibility tests
```

## Tests

Run the test suite with:

```bash
npm test
```

## License

MIT

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:F7DF1E,100:339933&height=100&section=footer" alt="" width="100%" />
