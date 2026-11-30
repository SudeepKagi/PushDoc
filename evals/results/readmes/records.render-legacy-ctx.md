<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# records

Records is a Python library for working with database query results. It helps Python developers access and export records.

![Last Commit](https://img.shields.io/github/last-commit/kennethreitz/records?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/kennethreitz/records?style=flat-square) ![License](https://img.shields.io/github/license/kennethreitz/records?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/kennethreitz/records/ci.yml?style=flat-square)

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

Records integrates with SQLAlchemy to provide keyed and attribute access to query-row fields. It wraps collections of records with iteration and indexing that cache rows as they are accessed, and uses Tablib datasets for export. The repository also includes a command-line interface and a test suite.

## Features

- Access query-row fields by key or attribute (`records.py:48-71`)
- Cache collection rows as you iterate or index them (`records.py:118-146`)
- Export records and collections through Tablib datasets (`records.py:91-104`)

## Tech Stack

| Layer                         | Technologies                                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------------- |
| Language                      | ![Python](https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white) |
| Database engine integration   | ![SQLAlchemy](https://img.shields.io/badge/SQLAlchemy-444444?style=flat-square)                     |
| Dataset and export support    | ![Tablib](https://img.shields.io/badge/Tablib-444444?style=flat-square)                             |
| Command-line argument parsing | ![docopt](https://img.shields.io/badge/docopt-444444?style=flat-square)                             |
| Test framework                | ![pytest](https://img.shields.io/badge/pytest-444444?style=flat-square)                             |

## Installation

```bash
git clone https://github.com/kennethreitz/records.git
cd records
records=records:cli
```

## Usage

- `records=records:cli` — documented at `setup.py:74`
- `pipenv run pytest tests` — documented at `Makefile:4`
- `tox` — documented at `Makefile:1-2`

## Architecture

The Records module imports SQLAlchemy for database toolkit integration, Tablib for dataset export, and Docopt for command-line argument parsing. Its tests are located in the test suite.

```mermaid
flowchart LR
  Records["Records module"]
  Tablib["Dataset exporter"]
  Docopt["CLI parser"]
  SQLAlchemy["Database toolkit"]
  Tests["Test suite"]
  Records -->|"imports"| Tablib
  Records -->|"imports"| Docopt
  Records -->|"imports"| SQLAlchemy
```

- `Records` — `records.py`
- `Tablib` — `records.py`
- `Docopt` — `records.py`
- `SQLAlchemy` — `records.py`
- `Tests` — `tests`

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
