<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# bottle

Bottle is a Python WSGI web framework for developers building web applications.

![Last Commit](https://img.shields.io/github/last-commit/bottlepy/bottle?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/bottlepy/bottle?style=flat-square) ![License](https://img.shields.io/github/license/bottlepy/bottle?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/bottlepy/bottle/run_tests.yml?style=flat-square)

</div>

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Installation](#installation)
- [Usage](#usage)
- [Project Structure](#project-structure)
- [Tests](#tests)
- [License](#license)

## Overview

Bottle applications register routes and dispatch requests through WSGI. The project includes built-in SimpleTemplate rendering, supports Jinja2, and allows plugins to wrap route callbacks. Its test suite uses shared helpers from `test/tools.py`.

## Tech Stack

| Layer                     | Technologies                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| Language                  | ![Python](https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white) |
| web application interface | ![WSGI](https://img.shields.io/badge/WSGI-444444?style=flat-square)                                 |
| build backend             | ![Flit](https://img.shields.io/badge/Flit-444444?style=flat-square)                                 |
| test runner               | ![pytest](https://img.shields.io/badge/pytest-444444?style=flat-square)                             |

## Architecture

The Bottle application registers routes and dispatches incoming requests. The test suite uses shared helpers from `test/tools.py`.

```mermaid
flowchart LR
  test_tools_py["Test utilities"]
  test___init___py["test/__init__.py"]
  test_test_auth_py["test/test_auth.py"]
  test_test_environ_py["test/test_environ.py"]
  test_test_exc_py["test/test_exc.py"]
  test_test_jinja2_py["test/test_jinja2.py"]
  test_test_mako_py["test/test_mako.py"]
  test_test_mount_py["test/test_mount.py"]
  test_test_outputfilter_p["test/test_outputfilter.py"]
  test_test_plugins_py["test/test_plugins.py"]
  test_test_route_py["test/test_route.py"]
  test_test_securecookies_["test/test_securecookies.py"]
  test___init___py -->|"imports"| test_tools_py
  test_test_auth_py -->|"imports"| test_tools_py
  test_test_environ_py -->|"imports"| test___init___py
  test_test_exc_py -->|"imports"| test_tools_py
  test_test_jinja2_py -->|"imports"| test_tools_py
  test_test_mako_py -->|"imports"| test_tools_py
  test_test_mount_py -->|"imports"| test_tools_py
  test_test_outputfilter_p -->|"imports"| test_tools_py
  test_test_plugins_py -->|"imports"| test___init___py
  test_test_route_py -->|"imports"| test_tools_py
  test_test_securecookies_ -->|"imports"| test_tools_py
```

- `test_tools_py` — `test/tools.py`
- `test___init___py` — `test/__init__.py`
- `test_test_auth_py` — `test/test_auth.py`
- `test_test_environ_py` — `test/test_environ.py`
- `test_test_exc_py` — `test/test_exc.py`
- `test_test_jinja2_py` — `test/test_jinja2.py`
- `test_test_mako_py` — `test/test_mako.py`
- `test_test_mount_py` — `test/test_mount.py`
- `test_test_outputfilter_p` — `test/test_outputfilter.py`
- `test_test_plugins_py` — `test/test_plugins.py`
- `test_test_route_py` — `test/test_route.py`
- `test_test_securecookies_` — `test/test_securecookies.py`

## Installation

```bash
git clone https://github.com/bottlepy/bottle.git
cd bottle
pip install -e .
```

## Usage

- `bottle` — defined in `pyproject.toml:53-54`
- `make test` — defined in `Makefile:4-6`
- `make coverage` — defined in `Makefile:8-10`
- `make build` — defined in `Makefile:12-14`
- `make docs` — defined in `Makefile:16-18`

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
make test
```

## License

Licensed under the **MIT** license.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f2027,100:2c5364&height=100&section=footer" alt="" width="100%" />
