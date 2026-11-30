<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# records

Records is a Python library for executing SQL and working with query results. It is for Python developers who need database queries, transactions, and result exports.

![Last Commit](https://img.shields.io/github/last-commit/kennethreitz/records?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/kennethreitz/records?style=flat-square) ![License](https://img.shields.io/github/license/kennethreitz/records?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/kennethreitz/records/ci.yml?style=flat-square)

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

Records executes parameterized SQL through SQLAlchemy and returns iterable record collections. It can also load SQL from files, manage transactions with a context manager, and export results through Tablib. The repository includes a test suite, a SQLite example, and package setup that registers the CLI.

## Features

- Execute parameterized SQL queries and return iterable record collections (`records.py:309`)
- Load SQL from files and execute it against a database (`records.py:323`)
- Manage transactions with a context manager that commits on success and rolls back on exceptions (`records.py:335`)
- Export record collections through Tablib in a requested format (`records.py:170`)
- Run a SQL query or file from the CLI and print or export its results (`records.py:460`)

## Tech Stack

| Layer                                         | Technologies                                                                                        |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Language                                      | ![Python](https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white) |
| database engine and SQL execution             | ![SQLAlchemy](https://img.shields.io/badge/SQLAlchemy-444444?style=flat-square)                     |
| tabular data and result export                | ![Tablib](https://img.shields.io/badge/Tablib-444444?style=flat-square)                             |
| command-line argument parsing                 | ![docopt](https://img.shields.io/badge/docopt-444444?style=flat-square)                             |
| package setup and console-script registration | ![setuptools](https://img.shields.io/badge/setuptools-444444?style=flat-square)                     |
| test runner                                   | ![pytest](https://img.shields.io/badge/pytest-444444?style=flat-square)                             |

## Installation

```bash
git clone https://github.com/kennethreitz/records.git
cd records
records=records:cli
```

## Usage

- `records=records:cli` — documented at `setup.py:74`
- `python setup.py register` — documented at `Makefile:7`
- `pipenv run pytest tests` — documented at `Makefile:3`
- `tox` — documented at `Makefile:1`

## Architecture

The test suite and SQLite example import the Records library, which executes queries and provides record collections. Package setup registers the CLI entry point.

```mermaid
flowchart LR
  records["Records Library"]
  tests["Test Suite"]
  example["SQLite Example"]
  setup["Package Setup"]
  tests -->|"imports"| records
  example -->|"imports"| records
  setup -->|"registers CLI"| records
```

- `records` — `records.py`
- `tests` — `tests`
- `example` — `examples/randomuser-sqlite.py`
- `setup` — `setup.py`

## Configuration

> [!NOTE]
> Environment variables listed below appear in repository source files or example env templates.

<details>
<summary>Environment variables (1)</summary>

| Variable       | Default | Description                                               |
| -------------- | ------- | --------------------------------------------------------- |
| `DATABASE_URL` | —       | Fallback database URL used when Database receives no URL. |

</details>

## Project Structure

<details>
<summary>Directory layout (depth 2)</summary>

```
├── .github/FUNDING.yml
├── .github/workflows/ci.yml
├── .travis.yml
├── LICENSE
├── Makefile
├── examples/randomuser-sqlite.py
├── records.py
├── requirements.txt
├── setup.py
├── tests/__init__.py
├── tests/conftest.py
├── tests/test_105.py
├── tests/test_69.py
├── tests/test_records.py
├── tests/test_transactions.py
```

</details>

## Tests

```bash
pipenv run pytest tests
```

## License

Licensed under the **ISC** license.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=100&section=footer" alt="" width="100%" />
