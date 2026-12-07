# pytest-web demo project

A small fake online shop with ~40 tests, built to show off pytest-web. It needs nothing beyond
pytest-web itself.

```bash
pip install pytest-web
pytest-web --cwd examples/demo
```

## What's inside

| Folder | What it shows |
|---|---|
| `tests/unit/` | Fast tests, a test class, and parametrized cases (one fails because of a rounding bug) |
| `tests/api/` | Pretend network latency, a `slow` marker, a test that is **skipped until you set `API_TOKEN`**, and an export test that prints 3,000 log lines and fails |
| `tests/ui/` | A 3 browsers × 2 environments parametrized checkout (one combination fails), plus a skipped test |
| `conftest.py` | Custom `--env` and `--slow-mo` options — they appear under **Project Options** in the Add Param dropdown. If `allure-pytest` is installed, results go to `allure-results/` |

A full run gives **35 passed, 3 failed, 2 skipped**. That takes about 5 seconds with 4 workers and
about 20 seconds with 1.

## Suggested walkthrough (for a screen recording)

1. **Fetch Tests** with the args box empty. Point out the file groups, the per-file checkboxes, and
   the dimmed parametrize ids such as `[safari-production]`.
2. Set **Workers** to `4` and press **⌘/Ctrl+Enter**. Watch the running dots, the progress bar, the
   per-file ✓/✗ badges and the browser tab title.
3. Click the **failed** counter, then expand `test_spring_sale_keeps_cents[19.99-16.99]` and click
   the **↗ file:line** link above the traceback to jump to the failing line in your editor.
4. Open the **Output Log**: 3,000+ lines from the export test, and the page stays smooth. Untick
   **Live**, then **⤓ Download** the full log.
5. Open **▸ Options → Env Vars**, add `API_TOKEN=demo-123`, and run `test_token_refresh`. It goes
   from skipped to passed.
6. Click **↻ Re-run failed (3)**.
7. Switch to **Sort: Slowest first**, use **⊟ / ⊞** to collapse or expand the files, and change the
   theme.
8. *(Optional, needs `pip install allure-pytest` and the [Allure CLI](https://allurereport.org/docs/v3/install/))*
   Click **Open Report** in the Allure bar, then the link that appears.
