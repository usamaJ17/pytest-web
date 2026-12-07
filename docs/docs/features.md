---
sidebar_position: 3
title: Features
---

# Features

## Fetch & select tests

Click **Fetch Tests** (or press `Enter` in the args bar) to collect all tests via `pytest --collect-only`. Tests are grouped by file.

From there you can:

- ✅ Check / uncheck individual tests, or a whole file with the checkbox in its header (filter-aware, like Select All)
- ✅ Use **Select All** to toggle only what's currently visible (filter-aware)
- ✅ Type in the **filter box** to search by test name
- ✅ Click any counter — **passed / failed / skipped** — to filter to that status; click again to clear

:::tip
The args bar accepts any pytest collection flags. For example, type `-m smoke` to fetch only tests marked `smoke`, or `tests/api/` to collect from a specific folder.
:::

---

## Parameterized tests

Every `@pytest.mark.parametrize` variant is auto-expanded as a **separate, individually selectable row**:

```
test_addition[1-2-3]
test_addition[10-20-30]
test_addition[100-200-300]
```

No setup needed — pytest-web uses pytest's own collection, so every variant shows up exactly as pytest sees it. You can run a single combination, a subset, or all of them.

The parameter id (the `[1-2-3]` part) is shown in a dimmer colour, so the test names stay easy to scan in long parametrized lists.

---

## Parallel runs with xdist

Set the **Workers** field to run tests in parallel using `pytest-xdist`:

| Workers | Behaviour |
|---------|-----------|
| `1` | Standard single-process pytest |
| `2+` | Runs with `-n <workers>`, distributed across processes |

pytest-xdist is installed automatically as a dependency. pytest-web handles the duplicate-event deduplication that xdist's master-worker report forwarding would otherwise cause.

---

## Run controls

- **▶ Run Selected** — runs only the checked tests that are currently visible under the active filter
- **↻ Re-run failed (N)** — runs every currently failed test in one click, regardless of checkboxes or filters
- **■ Cancel** — terminates the pytest process and all xdist workers cleanly (no zombie processes)

While a run is in progress, a **progress bar** shows `done/total · elapsed time` next to the buttons. It turns red as soon as anything fails, shows **Done** or **Stopped** at the end, and picks up where it was if you reload the page mid-run.

:::note
"Run Selected" respects your current filter. If you've filtered to "failed" and unchecked a few, only the remaining visible checked tests run — hidden tests are never silently included.
:::

---

## Param builder

The param builder and env vars live under **▸ Options** below the args bar — folded by default so the test list gets more room (the open/closed state is remembered).

The dropdown lets you add common pytest flags to the args bar without typing:

- `-k` — keyword expression
- `-m` — marker expression
- `--tb` — traceback style (`short`, `long`, `no`, `line`)
- `-x` — stop on first failure
- `--maxfail` — stop after N failures
- `-s` — don't capture stdout
- `-v` — verbose output

:::tip Type to search
Click the dropdown and start typing — it filters as you type, matching both the flag and its description (`hea` → `--headed`, `fail` → `-x`, `--maxfail`, `--lf`…). Use **↑ / ↓** and **Enter** to pick; for a flag, Enter again adds it. **Esc** closes the list.
:::

**Project-specific options** from your `conftest.py` or installed plugins (e.g. `--browser`, `--headed` from playwright) are **auto-detected** and added to the dropdown — no configuration needed.

---

## Env var injection

Inject environment variables into the test run without touching your shell or `.env` files:

1. Open **▸ Options** and click **+ Add** next to Env Vars
2. Type `NAME=value` in the Name field — it auto-splits on blur
3. Variables are saved to `localStorage` and restored on page reload — when Options is folded, it shows how many are set (e.g. `· 2 env vars`)

This is useful for switching between environments (`ENV=staging`), toggling feature flags, or injecting credentials for a specific run.

---

## Live status

While tests run, each row shows a **pulsing dot** that turns:

- 🟢 **Green** — passed
- 🔴 **Red** — failed
- 🟡 **Yellow** — skipped

Counters update in real time and **accumulate across runs** — so if you run a subset, results from tests not in this run are preserved. Only a fresh **Fetch Tests** resets everything.

Failed tests show an **expand button (▾)** — click it to see the full traceback inline without leaving the page. The traceback starts with a **↗ file:line** link that opens the failing line in your editor (the deepest frame in the test's own file, falling back to where the exception was raised).

### Per-file summary, collapse & sort

- Each file header shows **✓ passed · ✗ failed · – skipped** counts for that file; files with failures get a red name.
- **⊟ / ⊞** in the toolbar collapse or expand every file at once.
- **Sort: Slowest first** orders files by total duration and tests by duration within each file, so slow tests stand out. Re-ranks after each run (not mid-run, so rows don't jump around). Saved to `localStorage`.

---

## Output log

Pytest's stdout and stderr stream into a **collapsible panel** at the bottom of the page.

- Opens automatically when stderr has content (e.g. test failures, import errors)
- Shows all xdist worker output merged into a single stream
- Line count shown in the toggle header

Built for very noisy suites:

- **Live** toggle — untick it to stop streaming output to the browser. The server stops sending log lines to that tab entirely, so even huge outputs cost nothing. Saved to `localStorage`.
- **Batched rendering** — the server sends lines in batches (every 100 ms) and the page renders at most once per frame. Only the **last 5,000 lines** are kept on screen; the header shows e.g. `(60,083 lines, showing last 5,000)`.
- **Smart auto-scroll** — the panel follows new output only while you're at the bottom; scroll up to read and it stays put.
- **⤓ Download** — the server writes every run's full output to a temp file; download it any time (mid-run too), even with Live off.
- **Clear** — empties the panel.

---

## Command preview

The `$ pytest ...` command at the bottom updates live as you change selections, args, or workers.

- Click **⎘** to copy it to your clipboard — a small *“pytest command copied”* toast confirms it
- Useful for reproducing a run exactly in your terminal

:::note
`-k` and `-m` filters are **stripped** from the run command when you're running by explicit node IDs — they'd otherwise silently exclude tests whose names don't match the expression. The preview reflects this.
:::

---

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+Enter` (`⌘+Enter` on macOS) | Run selected tests — works even while typing in a field |
| `Esc` | Cancel the running tests (ignored while typing, or when it closes a menu) |
| `/` | Jump to the filter box |

The shortcuts are shown on the empty start screen and in the Run / Cancel button tooltips.

---

## Themes

Use the theme selector (top-right) to switch between **Light**, **Dark**, **Purple**, **Pink**, and **Forest** themes. Until you pick one, pytest-web follows your OS light/dark setting; after that your choice is saved to `localStorage`.

## Browser tab status

The tab title and icon show what's happening, so you can follow a long run from another tab: `(7/10) pytest-web` with a blue ring while running, then `✗ 3 failed`, `✓ 40 done` or `■ Stopped 4/10` with a red, green or grey icon.

---

## Open in editor

Hover any file row in the test list and you'll see a small **logo of your selected IDE** with a ↗ indicator. Click it to open that file in your editor.

Test rows have the same button on hover — it opens the file **at the line where that test is defined**. For failures, the **↗ file:line** link in the expanded traceback jumps straight to the failing line.

Pick the editor from the dropdown next to the theme selector (top-right). Supported:

- **VS Code** (default)
- **Cursor**
- **PyCharm**
- **Antigravity**

Works on Linux, macOS, and Windows — pytest-web triggers the editor's URL scheme (`vscode://`, `cursor://`, `pycharm://`, `antigravity://`), which the OS hands off to whichever app is registered for it.

:::note
Switching the editor in the dropdown updates the icon on every file row instantly. Your choice is saved to `localStorage` and restored on reload.
:::

:::tip
If clicking the icon does nothing, your editor isn't registered as a URL scheme handler for that protocol. For VS Code and Cursor this is set up automatically by their installers. For PyCharm, install **JetBrains Toolbox** which registers the `pycharm://` scheme system-wide.
:::
