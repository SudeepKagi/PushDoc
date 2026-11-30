<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:3776AB,100:2088FF&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# Bottle

Bottle is a fast, simple WSGI framework for small web applications. Use it to build Python web apps with routing, request and response handling, and configuration utilities.

![Last Commit](https://img.shields.io/github/last-commit/bottlepy/bottle?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/bottlepy/bottle?style=flat-square) ![License](https://img.shields.io/github/license/bottlepy/bottle?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/bottlepy/bottle/run_tests.yml?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/bottlepy/bottle/sync_branch.yml?style=flat-square)

</div>

## Features

- 🛣️ Define routes with decorators and mount applications
- 🔐 Protect routes with basic authentication
- 📥 Access request data, headers, cookies, and uploaded files
- ⚙️ Load and manage configuration values with `ConfigDict`
- 🧩 Use template support for SimpleTemplate, Jinja2, and Mako

## Tech Stack

| Layer         | Technologies                                                                                                               |
| ------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Backend       | ![Python](https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white)                        |
| Build         | ![Flit](https://img.shields.io/badge/Flit-444444?style=flat-square)                                                        |
| Testing       | ![pytest](https://img.shields.io/badge/pytest-444444?style=flat-square)                                                    |
| Documentation | ![Sphinx](https://img.shields.io/badge/Sphinx-444444?style=flat-square)                                                    |
| DevOps        | ![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?style=flat-square&logo=githubactions&logoColor=white) |

## Requirements

- Python 3.9 or later
- `make` for the repository’s Makefile commands

## Installation

Create a virtual environment and install the package with its development and documentation dependencies:

```bash
make venv
```

The Makefile creates `build/venv` and installs the project in editable mode with the `dev` and `docs` extras.

## Tests

Run the test suite using the Makefile target:

```bash
make test
```

To run tests with coverage reporting:

```bash
make coverage
```

## Project structure

- `.github/workflows/` — test and branch-sync workflows
- `docs/` — Sphinx documentation configuration and translation dependencies
- `test/` — unit and integration tests
- `LICENSE` — project license
- `Makefile` — environment, test, coverage, build, and documentation targets
- `pyproject.toml` — package metadata, dependencies, entry point, and pytest settings

## License

Bottle is distributed under the MIT License.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:3776AB,100:2088FF&height=100&section=footer" alt="" width="100%" />
