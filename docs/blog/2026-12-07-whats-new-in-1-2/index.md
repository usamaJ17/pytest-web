---
slug: whats-new-in-1-2
title: "What's new in pytest-web 1.1 & 1.2: re-run failed, a log panel that keeps up, and jump-to-line"
authors: usama
tags: [pytest, testing, developer-tools]
description: pytest-web 1.1 and 1.2 add one-click re-run of failures, a progress bar, per-file results, jump-to-line for failures, keyboard shortcuts, and a log panel that stays fast with tens of thousands of lines.
---

pytest-web 1.1 and 1.2 are mostly about the day-to-day loop: run, see what broke, jump to it, fix, re-run.
It also fixes the thing people hit most on big suites: the output log slowing the browser down.

```bash
pip install --upgrade pytest-web
```

{/* truncate */}

## A log panel that keeps up

Before, every line of pytest output went into the page on its own, with no limit. A noisy suite
could pile hundreds of thousands of elements into the page and make the browser lag.

Now:

- The server sends output in **batches every 100 ms**, and the page draws it once per frame.
- Only the **newest 5,000 lines** stay on screen. The header tells you, e.g.
  `(60,083 lines, showing last 5,000)`.
- **Live** toggle: untick it and the server stops sending output to that tab entirely.
- **⤓ Download** gives you the full, untruncated log of the last run, even mid-run.
- Auto-scroll only follows new output while you're at the bottom, so you can scroll up and read.

In our test, a run printing 60,000 lines showed no main-thread stall longer than 50 ms.

## Re-run failed, in one click

The most common loop now has its own button: **↻ Re-run failed (N)** runs every failed test,
whatever is checked or filtered. Results for everything else stay as they were.

## See where the run is

- A **progress bar** with `done/total · elapsed`. It turns red on the first failure and picks up
  where it was if you reload the page mid-run.
- **Per-file badges** (✓ 3 ✗ 1 – 1) in each file header, plus collapse/expand-all buttons.
- **Sort: Slowest first** to find the tests that drag your suite down.
- The **browser tab** shows `(7/10)` while running and `✗ 3 failed` when done, so you can watch a
  long run from another tab.

## Jump straight to the code

Hover a test row and click the editor icon to open the test **at its definition**. Expand a failure
and the traceback starts with a **↗ file:line** link to the failing line. Works with VS Code,
Cursor, PyCharm and Antigravity.

## Smaller things in 1.1

- The param builder and env vars are folded under **▸ Options**, giving the test list more room.
- The theme follows your OS light/dark setting until you pick one.
- Buttons, counters and file headers work with the keyboard.

## New in 1.2

- **Keyboard shortcuts**: `Ctrl/⌘+Enter` runs, `Esc` cancels, `/` focuses the filter.
- A **checkbox on each file header** selects or deselects the whole file.
- Parametrize ids like `[safari-production]` are dimmed so test names line up.
- The **Add Param** dropdown is searchable: type `hea` and it narrows to `--headed`.
- `pytest-web --version`.
- A cancelled run now shows "Stopped" in the tab title instead of "done".

## Breaking-ish: Python 3.10+

Python 3.9 reached end of life in October 2025, so pytest-web 1.1+ needs **Python 3.10 or newer**.
On 3.9, pip keeps installing 1.0.

## Try it on the demo suite

The repo now ships a small fake-shop suite with failures, skips, parametrize and a noisy test,
handy for a quick look:

```bash
git clone https://github.com/usamaJ17/pytest-web.git
pytest-web --cwd pytest-web/examples/demo
```

Feedback and ideas are welcome on [GitHub](https://github.com/usamaJ17/pytest-web/issues).
