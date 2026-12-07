# pytest-web

[![PyPI version](https://img.shields.io/pypi/v/pytest-web.svg)](https://pypi.org/project/pytest-web/)
[![Python versions](https://img.shields.io/pypi/pyversions/pytest-web.svg)](https://pypi.org/project/pytest-web/)
[![CI](https://github.com/usamaJ17/pytest-web/actions/workflows/ci.yml/badge.svg)](https://github.com/usamaJ17/pytest-web/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

A lightweight local web UI for discovering, selecting, and running pytest suites — with real-time pass/fail status, filtering, env-var injection, and on-demand Allure reports.

<div align="center">
  <video src="https://github.com/user-attachments/assets/a212df64-d2cd-46c3-8dc1-176d58691a61" autoplay loop muted playsinline width="100%"></video>
</div>

## Install

```bash
pip install pytest-web
```

Must be installed in the **same Python environment** as your project's pytest.

## Quick start

```bash
cd your-project
pytest-web
```

Opens `http://127.0.0.1:8000` in your browser automatically.

### Try it on the demo project

Don't have a suite handy? The repo includes a small fake-shop suite (~40 tests, with a few planted
failures, skips and a noisy test) in [`examples/demo`](examples/demo):

```bash
git clone https://github.com/usamaJ17/pytest-web.git
pytest-web --cwd pytest-web/examples/demo
```

## CLI flags

| Flag | Default | Description |
|---|---|---|
| `--port` | `8000` | Port to listen on |
| `--host` | `127.0.0.1` | Bind host |
| `--cwd` | current dir | Project root (where `pytest.ini` lives) |
| `--no-browser` | — | Skip auto-opening the browser |
| `--version` | — | Print the installed version and exit |

## Features

### Fetch & select tests

Click **Fetch Tests** (or press Enter in the path/args box) to collect all tests via `pytest --collect-only`. Tests are grouped by file. You can:

- Check/uncheck individual tests, or a whole file with the checkbox in its header
- Use **Select All** to toggle only what's currently visible
- Type in the **filter box** to search by test name
- Click any counter (**passed / failed / skipped**) to filter to that status — click again to clear

### Parameterized tests

Every `@pytest.mark.parametrize` variant is auto-expanded as a separate, individually selectable row (e.g. `test_addition[1-2-3]`, `test_addition[10-20-30]`, …) — no setup needed, since pytest-web uses pytest's own collection. You can run a single combination, a few, or all of them. The parameter id (`[1-2-3]`) is shown dimmed so the test names line up.

### Run controls

- **Workers** — number of parallel workers (`-n`). Overrides any `-n` in `pytest.ini addopts`.
- **▶ Run Selected** — runs only checked tests that are currently visible
- **↻ Re-run failed** — runs every failed test in one click, ignoring checkboxes and filters
- **■ Cancel** — terminates the pytest process and all xdist workers cleanly
- A **progress bar** with done/total and elapsed time sits next to the buttons, and survives a page reload mid-run

### Param builder

Under **▸ Options** (folded by default to give the test list room), use the dropdown to add common pytest flags (`-k`, `-m`, `--tb`, `-x`, `--maxfail`, etc.) to the args bar without typing. Type to filter it — e.g. `hea` narrows the list to `--headed` — then use ↑/↓ and Enter. Project-specific options from your `conftest.py` or installed plugins (e.g. `--browser`, `--headed`) are auto-detected and added to the dropdown.

### Env vars

Also under **▸ Options** — the folded row shows how many are set. Inject environment variables for the test run. Type `NAME=value` in the Name field and it auto-splits on blur. Variables are saved to `localStorage` and restored on reload.

### Live status

While tests run, each row shows a pulsing dot (running) that turns green/red/yellow on completion. The counters update in real time and **accumulate across runs** — so if you run a subset, the results from tests not in that run are preserved in the counters.

Each file header shows its own **✓ passed / ✗ failed / – skipped** counts (files with failures are highlighted). Use **⊟ / ⊞** to collapse or expand every file, and **Sort: Slowest first** to rank files and tests by duration.

Expanding a failed test shows its traceback with a **↗ file:line** link that opens the failing line in your editor. Hovering a test row shows an editor icon that opens the test's definition.

### Output log

Pytest's stdout/stderr streams in a collapsible panel at the bottom. Opens automatically if stderr has output (e.g. failures).

- **Live** — untick to stop streaming output to the browser entirely (the server stops sending it). Useful for very noisy suites; saved to `localStorage`.
- Output is batched and only the **last 5,000 lines** are kept on screen, so huge logs don't slow the page down. Auto-scroll pauses while you scroll up to read.
- **⤓ Download** — the full, untruncated output of the last run (works even with Live off, and mid-run).
- **Clear** — empties the panel.

### Command preview

The `$ pytest ...` command preview updates as you change selections, args, or workers. Click **⎘** to copy it — a toast confirms the copy.

### Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+Enter` (`⌘+Enter` on macOS) | Run selected tests — works even while typing in a field |
| `Esc` | Cancel the running tests (ignored while typing, or when it closes a menu) |
| `/` | Jump to the filter box |

---

## Allure report (on demand)

If you use [Allure](https://allurereport.org/) for test reporting, pytest-web can generate and serve the Allure report with **history tracking** built in.

### Requirements

Install the Allure CLI globally (separate from the Python package):
https://allurereport.org/docs/v3/install/

### Setup

Your project should have `--alluredir` in `pytest.ini` (or `pyproject.toml`):

```ini
# pytest.ini
[pytest]
addopts = --alluredir=test/allure-results --clean-alluredir
```

pytest-web auto-detects this path. If it isn't in your config (e.g. you set it from `conftest.py`), an `allure-results` folder in the project root is picked up instead. You can also enter or override it manually in the **Allure** bar at the bottom of the page.

### Usage

1. Run your tests (they populate the results directory)
2. Click **Open Report** in the Allure bar
3. The report is generated and served on a local port
4. A link to it appears in the Allure bar — click it to open the report

The Allure bar only appears when the `allure` command is installed.

Click **Stop** to shut down the Allure server.

### History / trends

Every time you click **Open Report**, pytest-web copies the history from the previous report back into the results directory before regenerating. This means Allure's **trend graphs and history tabs work automatically** — no manual setup required.

The report is written to `allure-report/` next to your results directory (e.g. if results are in `test/allure-results`, the report is at `test/allure-report`).

> **Note:** The Allure server is completely independent of the test runner. You can run tests while the Allure server is up, and vice versa.

---

## How it works

1. **Discover** — `pytest --collect-only -p pytest_web.plugin` writes the collected node IDs (and each test's line number) to a temp file and returns them to the UI.
2. **Run** — `pytest <selected-ids> -n <workers> -p pytest_web.plugin` is launched as a subprocess. The plugin fires HTTP webhooks back to the FastAPI server at each test start/end.
3. **Stream** — the server broadcasts those events over WebSocket to all connected browser tabs. The UI updates each row's status dot and counters in real time. pytest's own output is batched every 100 ms, sent to tabs with **Live** on, and written to a file you can download.
4. **Allure** — `allure generate` builds the HTML report (with history), then Python's built-in `http.server` serves it on a separate port (works with Allure 2 and 3).

Your `pytest.ini`, `conftest.py`, fixtures, and plugins are all used normally — pytest-web just wraps the command.

## Compatibility

- Python 3.10 – 3.14
- pytest 7+
- pytest-xdist 3+ (installed automatically as a dependency)
- Works with any pytest plugin (playwright, django, anyio, etc.)
