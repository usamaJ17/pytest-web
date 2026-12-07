---
slug: /
sidebar_position: 1
title: Introduction
---

# pytest-web

[![PyPI version](https://img.shields.io/pypi/v/pytest-web.svg)](https://pypi.org/project/pytest-web/)
[![Python versions](https://img.shields.io/pypi/pyversions/pytest-web.svg)](https://pypi.org/project/pytest-web/)
[![CI](https://github.com/usamaJ17/pytest-web/actions/workflows/ci.yml/badge.svg)](https://github.com/usamaJ17/pytest-web/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

**A lightweight local web UI for discovering, selecting, and running pytest suites** — with real-time pass/fail status, filtering, env-var injection, and on-demand Allure reports.

---

## Install

```bash
pip install pytest-web
```

Must be installed in the **same Python environment** as your project's pytest.

---

## Quick start

```bash
cd your-project
pytest-web
```

Opens `http://127.0.0.1:8000` in your browser automatically.

That's it. No config files, no setup — pytest-web discovers your tests using your existing `pytest.ini`, `conftest.py`, and fixtures.

---

## What you get

- **Fetch & select tests** — collect your whole suite, check/uncheck individual tests or entire files
- **Run in parallel** — built-in xdist support, just set the workers count
- **Live status & progress** — every row updates in real time, with a progress bar and per-file pass/fail counts
- **Re-run failed** — one click re-runs every failure
- **Jump to the code** — open a test, or the exact failing line, in VS Code, Cursor, PyCharm or Antigravity
- **Handles huge output** — the log panel stays fast with tens of thousands of lines; turn live output off and download the full log
- **Filter by outcome** — click passed / failed / skipped to focus on what matters
- **Env var injection** — pass environment variables to the test process without touching your shell
- **Allure reports** — generate and serve Allure reports with history tracking, in one click
- **Keyboard shortcuts** — `Ctrl/⌘+Enter` to run, `Esc` to cancel, `/` to filter
- **Zero interference** — your `conftest.py`, fixtures, and plugins all work exactly as normal

:::tip Try it without your own suite
The repo ships a demo project with ~40 tests: `pytest-web --cwd examples/demo` from a clone of the repo.
:::

---

## Next steps

- [Installation](./installation) — pip, virtualenv, and project setup
- [Features](./features) — full walkthrough of every feature
- [CLI Reference](./cli-reference) — all flags and options
- [Allure Reports](./allure) — setting up Allure integration
- [How It Works](./how-it-works) — architecture overview
- [Contributing](./contributing) — run it locally and send a PR
