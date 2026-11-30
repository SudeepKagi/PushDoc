<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:3776AB,100:444444&height=140&section=header" alt="Decorative gradient banner" width="100%" />

# records

`records` provides a small Python interface for running SQL queries and working with their results as records and collections.

![Last Commit](https://img.shields.io/github/last-commit/kennethreitz/records?style=flat-square) ![Top Language](https://img.shields.io/github/languages/top/kennethreitz/records?style=flat-square) ![License](https://img.shields.io/github/license/kennethreitz/records?style=flat-square) ![Build](https://img.shields.io/github/actions/workflow/status/kennethreitz/records/ci.yml?style=flat-square)

</div>

## Features

- 🗃️ Run SQL queries through `records.Database`
- 📄 Access query results as iterable, indexable `RecordCollection` objects
- 🔎 Read record values by column name, attribute, or integer index
- 📤 Export records and collections through Tablib
- 🔐 Manage transactions with a context manager or explicit commit and rollback

## Tech Stack

| Layer   | Technologies                                                                                                                                                                                                                                                                                                                        |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend | ![Python](https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white) ![SQLAlchemy](https://img.shields.io/badge/SQLAlchemy-444444?style=flat-square) ![Tablib](https://img.shields.io/badge/Tablib-444444?style=flat-square) ![docopt](https://img.shields.io/badge/docopt-444444?style=flat-square) |
| Testing | ![pytest](https://img.shields.io/badge/pytest-444444?style=flat-square)                                                                                                                                                                                                                                                             |

## Requirements

- Python
- Dependencies declared in `setup.py`
- For the repository's test setup, `pytest` and the PostgreSQL extra are listed in `requirements.txt`

## Installation

Install the package and its PostgreSQL extra with pip:

```bash
python -m pip install -e ".[pg]"
```

Install the listed test dependencies with:

```bash
python -m pip install -r requirements.txt
```

## Usage

Create a database connection, run a query, and export its results as CSV:

```python
import records

db = records.Database("sqlite:///:memory:")
db.query("CREATE TABLE people (name TEXT)")
db.query("INSERT INTO people (name) VALUES (:name)", name="Ada")

rows = db.query("SELECT name FROM people")
print(rows.export("csv"))
db.close()
```

Use a transaction context to commit successful work or roll back when an exception occurs:

```python
with db.transaction() as conn:
    conn.query("INSERT INTO people (name) VALUES (:name)", name="Grace")
```

## Project structure

```text
.
├── .github/
│   ├── FUNDING.yml           # Funding configuration
│   └── workflows/ci.yml      # CI workflow
├── examples/
│   └── randomuser-sqlite.py  # SQLite example using fetched user data
├── tests/                    # pytest fixtures and tests
├── LICENSE                   # License file
├── Makefile                  # Test and publishing targets
├── records.py                # Database, record, and collection implementation
├── requirements.txt          # Editable package and test dependencies
└── setup.py                  # Package metadata and console-script entry point
```

## Tests

Run the test suite directly with:

```bash
pytest tests
```

The Makefile also defines a `test` target that initializes the Pipenv development environment before running the tests:

```bash
make test
```

## License

The repository includes a `LICENSE` file.

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:3776AB,100:444444&height=100&section=footer" alt="" width="100%" />
