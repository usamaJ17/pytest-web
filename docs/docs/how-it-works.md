---
sidebar_position: 6
title: How It Works
---

# How It Works

pytest-web is a thin layer around standard pytest — it doesn't replace or patch pytest, it just orchestrates it.

---

## Architecture overview

```
Browser (UI)
    │  WebSocket (live events)
    │  HTTP (fetch/run/cancel)
    ▼
FastAPI server  ←──── HTTP webhook ────  pytest subprocess
(server.py)                               (plugin.py loaded)
    │
    └── spawns ──► pytest --collect-only   (Discover)
    └── spawns ──► pytest <nodeids> -n N   (Run)
```

---

## Step by step

### 1. Discover

When you click **Fetch Tests**, the server runs:

```bash
pytest --collect-only -q -p pytest_web.plugin
```

The plugin writes all collected node IDs — plus the line each test is defined on, used by "open in editor" — to a temp JSON file. The server reads that file and returns the list to the browser. The browser renders one row per test, grouped by file.

The `-k` / `-m` args you type are passed straight to pytest's collector — so pytest's own filtering logic applies, including parametrize expansion.

### 2. Run

When you click **▶ Run Selected**, the server launches:

```bash
pytest <selected-nodeids> -n <workers> -p pytest_web.plugin
```

The plugin is injected via `-p pytest_web.plugin`. It reads two environment variables set by the server:

| Variable | Purpose |
|----------|---------|
| `PYTEST_WEB_WEBHOOK` | URL to POST events to |
| `PYTEST_WEB_RUN_ID` | UUID to correlate events with the current run |

### 3. Stream events

The server announces the run to the browser itself (`session_start`) as soon as it launches pytest. As tests run, the plugin fires HTTP POSTs to `POST /internal/event` on the FastAPI server:

| Event | When |
|-------|------|
| `session_start` | After collection — only refines the test count (the xdist controller doesn't collect, so it may never fire) |
| `test_start` | When a test begins executing |
| `test_end` | When a test finishes — outcome, duration, traceback, and the failing file/line |
| `session_end` | When the entire run finishes |

Events are queued and sent **in order** by a single background thread, so they never block test execution. `session_start` is the exception: it's sent synchronously so it can't arrive after the first `test_start`.

### 4. Broadcast to browser

The server receives each event and broadcasts it over **WebSocket** to all connected browser tabs. The browser updates the test row's status dot and counters in real time.

On WebSocket connect (or reconnect), the server sends a **snapshot** of current run state — including when the run started — so a refreshed browser tab can rebuild the live view and progress bar without missing anything.

### 5. Output log

The server reads pytest's stdout/stderr line by line and:

- writes every line to a temp file, served at `GET /log` (the **⤓ Download** button);
- buffers lines and sends them over WebSocket in **batches every 100 ms** (at most 2,000 per batch — under a flood the oldest are skipped, but they're still in the file);
- skips tabs that turned **Live** off — a tab can send `{"type": "subscribe", "logs": false}` and gets no log traffic at all.

The browser renders each batch once per animation frame and keeps only the newest 5,000 lines in the page.

### 6. xdist deduplication

When running with multiple workers, `pytest-xdist` re-fires each worker's report in the master process. Without deduplication, every test would be counted twice. pytest-web tracks `started` and `finished` node ID sets per run and silently drops duplicate events.

---

## Key design decisions

**No monkey-patching** — the plugin only uses standard pytest hooks (`pytest_sessionstart`, `pytest_collection_finish`, `pytest_runtest_logstart`, `pytest_runtest_logreport`, `pytest_sessionfinish`). Your test suite runs identically with or without the plugin.

**Safe to load anywhere** — the plugin is a no-op when `PYTEST_WEB_WEBHOOK` and `PYTEST_WEB_COLLECT_FILE` are absent. You can add `-p pytest_web.plugin` to your `addopts` permanently and it won't affect normal pytest runs.

**No build step** — the frontend is vanilla JS with no bundler. `static/app.js` is served directly. Frontend changes are visible on browser refresh with zero tooling.
