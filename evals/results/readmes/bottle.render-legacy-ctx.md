<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# bottle

Bottle is a Python library for building WSGI web applications. It is for developers who need an application object with routing and request and response handling.

![Last Commit](https://img.shields.io/github/last-commit/bottlepy/bottle?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/bottlepy/bottle?style=flat-square) ![License](https://img.shields.io/github/license/bottlepy/bottle?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/bottlepy/bottle/run_tests.yml?style=flat-square)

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

Bottle provides a Python application object and supports route registration, authentication, request and response context-local objects, and template rendering with Jinja2 and Mako. Its configuration dictionaries support overlays, and it can handle uploaded files and save them to disk or buffers. The repository includes a test suite, documentation configuration, build tasks, and a test workflow.

## Tech Stack

| Layer                               | Technologies                                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------------------------------- |
| Language                            | ![Python](https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white) |
| Web application framework interface | ![WSGI](https://img.shields.io/badge/WSGI-444444?style=flat-square)                                 |
| Build backend                       | ![Flit](https://img.shields.io/badge/Flit-444444?style=flat-square)                                 |
| Test runner                         | ![pytest](https://img.shields.io/badge/pytest-444444?style=flat-square)                             |

## Installation

```bash
git clone https://github.com/bottlepy/bottle.git
cd bottle
pip install -e .
```

## Usage

- `bottle` — defined in `pyproject.toml:53-54`
- `$(VENV)/bin/pytest` — defined in `Makefile:4-6`
- `$(VENV)/bin/pytest -q --cov=bottle --cov-report=term --cov-report=html:build/htmlcov` — defined in `Makefile:8-10`
- `$(VENV)/bin/python -m build` — defined in `Makefile:12-14`
- `$(VENV)/bin/sphinx-build -b html docs build/docs/html/;` — defined in `Makefile:16-18`

## Architecture

The test suite imports the Bottle package to exercise its behavior. The repository also defines documentation configuration, build tasks, and a test workflow.

```mermaid
flowchart LR
  test_test_environ_py["test/test_environ.py"]
  test___init___py["test/__init__.py"]
  test_test_environ_py -->|"imports"| test___init___py
```

- `test_test_environ_py` — `test/test_environ.py`
- `test___init___py` — `test/__init__.py`

## Project Structure

<details>
<summary>Directory layout (depth 2)</summary>

```
├── .github/FUNDING.yml
├── .github/workflows/run_tests.yml
├── .github/workflows/sync_branch.yml
├── .readthedocs.yaml
├── AGENTS.md
├── LICENSE
├── Makefile
├── docs/_locale/requirements.txt
├── docs/conf.py
├── pyproject.toml
├── test/__init__.py
├── test/build_python.sh
├── test/example_settings.py
├── test/test_app.py
├── test/test_auth.py
├── test/test_config.py
├── test/test_contextlocals.py
├── test/test_environ.py
├── test/test_exc.py
├── test/test_fileupload.py
├── test/test_formsdict.py
├── test/test_html_helper.py
├── test/test_importhook.py
├── test/test_jinja2.py
├── test/test_mako.py
├── test/test_mdict.py
├── test/test_mount.py
├── test/test_multipart.py
├── test/test_oorouting.py
├── test/test_outputfilter.py
├── test/test_plugins.py
├── test/test_resources.py
├── test/test_route.py
├── test/test_router.py
├── test/test_securecookies.py
├── test/test_sendfile.py
├── test/test_stpl.py
├── test/test_wsgi.py
├── test/tools.py
```

</details>

## Tests

```bash
$(VENV)/bin/pytest
```

## License

Licensed under the **MIT** license.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=100&section=footer" alt="" width="100%" />
