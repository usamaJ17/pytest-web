'use strict';

// ── State ─────────────────────────────────────────────────────────
const state = {
  tests: new Map(),   // nodeid → { selected, status, duration, longrepr, crash, line }
  rows: new Map(),    // nodeid → row element (avoids a DOM query per WS event)
  groups: new Map(),  // file → { el, body, stats, ids } in collection order
  totals: { total: 0, passed: 0, failed: 0, skipped: 0, running: 0 },
  running: false,
  runId: null,
  // Current/last run: which tests it covers and how far along it is
  run: { ids: new Set(), total: 0, done: 0, failed: 0, startedAt: null, endedAt: null, timer: null },
  sort: 'default',    // 'default' | 'duration'
  tabStatus: null,    // last favicon state drawn: 'idle' | 'running' | 'passed' | 'failed'
  envVars: [],        // [{k, v}]
  logOpen: false,
  log: {
    enabled: true,    // live streaming on/off (persisted)
    available: false, // server has a log file for the last run
    pending: [],      // [[stream, line]] waiting for the next animation frame
    rafId: null,
    received: 0,      // lines produced by the run, including ones never rendered
  },
  ws: null,
  wsConnected: false,
  reconnectDelay: 1000,
  statusFilter: 'all',  // 'all' | 'passed' | 'failed' | 'skipped'
  textFilter:   '',
  allure: {
    available: false,
    detectedDir: '',
    serving: false,
    url: null,
    loading: false,
  },
  editor: 'vscode',
  cwd: '',
};

const STATUS = {
  IDLE: 'idle', QUEUED: 'queued', RUNNING: 'running',
  PASSED: 'passed', FAILED: 'failed', SKIPPED: 'skipped',
};

// Lines kept in the log panel; older ones are dropped (the full log is downloadable)
const LOG_MAX_DOM_LINES = 5000;

// Terminal colour codes (present when FORCE_COLOR / PY_COLORS is set) render as junk
const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const stripAnsi = s => s.replace(ANSI_RE, '');

// ── DOM helpers ───────────────────────────────────────────────────
const $  = id => document.getElementById(id);
const mk = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls)  e.className   = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

// ── Preferences (localStorage) ────────────────────────────────────
function loadPrefs() {
  try {
    $('args').value       = localStorage.getItem('pw.args')      || '';
    $('workers').value    = localStorage.getItem('pw.workers')   || 1;
    $('allure-dir').value = localStorage.getItem('pw.allureDir') || '';
    state.envVars         = JSON.parse(localStorage.getItem('pw.envVars') || '[]');
    state.log.enabled     = localStorage.getItem('pw.liveLogs') !== 'false';
    state.sort            = localStorage.getItem('pw.sort') === 'duration' ? 'duration' : 'default';
    renderEnvVars();
    updateCommandPreview();
    $('options-panel').open = localStorage.getItem('pw.optionsOpen') === 'true';
  } catch (_) {}
  $('log-live').checked = state.log.enabled;
  $('sort-select').value = state.sort;
  updateLogCount();
}

function savePrefs() {
  try {
    localStorage.setItem('pw.args',     $('args').value);
    localStorage.setItem('pw.workers',  $('workers').value);
    localStorage.setItem('pw.envVars',  JSON.stringify(state.envVars));
    localStorage.setItem('pw.liveLogs', String(state.log.enabled));
    localStorage.setItem('pw.sort',     state.sort);
  } catch (_) {}
  updateOptionsHint();
}

function updateOptionsHint() {
  // Folded Options still tell you whether env vars are being injected
  const n = state.envVars.filter(ev => ev.k.trim()).length;
  $('options-hint').textContent = n ? `· ${n} env var${n === 1 ? '' : 's'}` : '';
}

// ── WebSocket ─────────────────────────────────────────────────────
function initWS() {
  const ws = new WebSocket(`ws://${location.host}/ws`);
  state.ws = ws;

  ws.onopen = () => {
    state.wsConnected    = true;
    state.reconnectDelay = 1000;
    setWSIndicator(true);
    sendLogSubscription();
  };

  ws.onmessage = ({ data }) => {
    try { handleWSMsg(JSON.parse(data)); } catch (e) { console.error(e); }
  };

  ws.onclose = ws.onerror = () => {
    state.wsConnected = false;
    state.ws          = null;
    setWSIndicator(false);
    setTimeout(initWS, state.reconnectDelay);
    state.reconnectDelay = Math.min(state.reconnectDelay * 1.5, 5000);
  };
}

function setWSIndicator(connected) {
  const el = $('ws-status');
  el.dataset.connected = connected;
  el.title = connected ? 'Connected' : 'Disconnected — reconnecting…';
}

// ── WebSocket message router ──────────────────────────────────────
function handleWSMsg(msg) {
  switch (msg.type) {
    case 'snapshot':      onSnapshot(msg);      break;
    case 'session_start': onSessionStart(msg);  break;
    case 'test_start':    onTestStart(msg);      break;
    case 'test_end':      onTestEnd(msg);        break;
    case 'session_end':   onSessionEnd(msg);     break;
    case 'log_batch':     onLogBatch(msg);       break;
  }
}

function onSnapshot(msg) {
  // Fired once on WS connect. If a run is in progress, sync test states.
  if (msg.has_log) { state.log.available = true; updateLogCount(); }
  if (!msg.running) return;
  state.running = true;
  state.runId   = msg.run_id;
  const states  = Object.entries(msg.test_states || {});
  for (const [nodeid, status] of states) {
    const t = state.tests.get(nodeid);
    if (t) { t.status = status; refreshRow(nodeid); }
  }
  recomputeTotals();
  setRunningUI(true);
  const done = states.filter(([, s]) => s !== STATUS.RUNNING).length;
  startRunProgress(msg.totals?.total || states.length, msg.started_at, done);
}

function onSessionStart(msg) {
  state.running = true;
  state.runId   = msg.run_id;
  // Tests in this run reset to QUEUED (regardless of prior status — the user
  // explicitly chose to run them again, so the prior outcome no longer
  // applies). Other tests keep their old status, so the counter history for
  // tests not in this run is preserved. A run started from another tab has
  // no local id list, so fall back to the current selection.
  const ids = state.run.ids;
  for (const [nodeid, t] of state.tests) {
    if (ids.size ? ids.has(nodeid) : t.selected) {
      t.status   = STATUS.QUEUED;
      t.duration = null;
      t.longrepr = null;
      t.crash    = null;
      refreshRow(nodeid);
      const row = rowEl(nodeid);
      const detail = row && row.nextElementSibling;
      if (detail && detail.classList.contains('longrepr-detail')) detail.remove();
    }
  }
  recomputeTotals();
  setRunningUI(true);
  startRunProgress(ids.size || msg.total, msg.started_at, 0);
  clearLog();
  state.log.available = true;
  updateLogCount();
}

function onTestStart(msg) {
  const t = state.tests.get(msg.nodeid);
  if (t) { t.status = STATUS.RUNNING; refreshRow(msg.nodeid); }
  recomputeTotals();
  // Running tests must always appear, even under a status filter. With no
  // status filter, visibility can't change, so skip the full-list pass.
  if (state.statusFilter !== 'all') applyFilter();
}

function onTestEnd(msg) {
  const t = state.tests.get(msg.nodeid);
  if (t) {
    t.status   = msg.outcome;
    t.duration = msg.duration;
    t.longrepr = msg.longrepr || null;
    t.crash    = msg.crash || null;
    refreshRow(msg.nodeid);
  }
  state.run.done++;
  if (msg.outcome === STATUS.FAILED) state.run.failed++;
  updateRunProgress();
  recomputeTotals();
  if (state.statusFilter !== 'all') applyFilter(); // test moved to a terminal status
}

function onSessionEnd(_msg) {
  state.running = false;
  state.runId   = null;
  // Any tests still queued/running when the run ended were cancelled — reset
  // them to IDLE so they don't pollute counter history with a stale running state
  for (const [nodeid, t] of state.tests) {
    if (t.status === STATUS.QUEUED || t.status === STATUS.RUNNING) {
      t.status = STATUS.IDLE;
      refreshRow(nodeid);
    }
  }
  recomputeTotals();
  setRunningUI(false);
  stopRunProgress();
  state.run.ids = new Set();
  if (state.sort === 'duration') applySort(); // new durations — re-rank once, not mid-run
  applyFilter();
  loadAllureStatus(); // a first run may have just created the results folder
}

// ── Run progress ──────────────────────────────────────────────────
function formatElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

function startRunProgress(total, startedAtSec, done) {
  const r = state.run;
  r.total     = total || 0;
  r.done      = done || 0;
  r.failed    = 0;
  r.startedAt = startedAtSec ? startedAtSec * 1000 : Date.now();
  r.endedAt   = null;
  clearInterval(r.timer);
  r.timer = setInterval(updateRunProgress, 1000);
  $('run-progress').hidden = false;
  updateRunProgress();
}

function stopRunProgress() {
  const r = state.run;
  clearInterval(r.timer);
  r.timer   = null;
  r.endedAt = Date.now();
  updateRunProgress();
}

function updateRunProgress() {
  const r = state.run;
  if (r.startedAt == null) return;
  const elapsed = formatElapsed((r.endedAt || Date.now()) - r.startedAt);
  const pct     = r.total ? Math.min(100, (r.done / r.total) * 100) : 0;
  const fill    = $('progress-fill');
  fill.style.width     = `${pct}%`;
  fill.dataset.failed  = r.failed > 0;
  let text = `${r.done}/${r.total} · ${elapsed}`;
  if (r.endedAt) text = (r.done < r.total ? 'Stopped ' : 'Done ') + text;
  $('progress-text').textContent = text;
  updateTabStatus();
}

// ── Browser tab status (title + favicon) ──────────────────────────
// Lets you follow a long run from another tab. Fixed colours: a favicon
// can't read the page's CSS variables.
const TAB_COLORS = { idle: '#8080a8', running: '#4878d0', passed: '#2d9a5e', failed: '#d0392b' };

function updateTabStatus() {
  const r = state.run;
  let status = 'idle';
  let title  = 'pytest-web';
  if (r.startedAt != null && !r.endedAt) {
    status = 'running';
    title  = `(${r.done}/${r.total}) pytest-web`;
  } else if (r.endedAt) {
    const stopped = r.done < r.total;
    status = r.failed ? 'failed' : stopped ? 'idle' : 'passed';
    if (r.failed)     title = `✗ ${r.failed} failed · pytest-web`;
    else if (stopped) title = `■ Stopped ${r.done}/${r.total} · pytest-web`;
    else              title = `✓ ${r.done} done · pytest-web`;
  }
  if (document.title !== title) document.title = title;
  if (state.tabStatus === status) return;
  state.tabStatus = status;
  const color = TAB_COLORS[status];
  // Ring while running, solid dot when idle/finished
  const shape = status === 'running'
    ? `<circle cx="16" cy="16" r="11" fill="none" stroke="${color}" stroke-width="6"/>`
    : `<circle cx="16" cy="16" r="14" fill="${color}"/>`;
  $('favicon').href = 'data:image/svg+xml,' +
    encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${shape}</svg>`);
}

function resetTabStatus() {
  state.run.startedAt = null;
  state.run.endedAt   = null;
  $('run-progress').hidden = true;
  updateTabStatus();
}

// ── Test list ─────────────────────────────────────────────────────
function buildTestList(nodeids, lines = {}) {
  if (!state.running) resetTabStatus();
  state.tests.clear();
  state.rows.clear();
  state.groups.clear();
  // Reset filters so the fresh list shows everything
  state.statusFilter = 'all';
  state.textFilter   = '';
  $('filter').value  = '';
  for (const el of document.querySelectorAll('.cnt[data-filter]')) {
    el.dataset.active = (el.dataset.filter === 'all') ? 'true' : 'false';
    el.setAttribute('aria-pressed', el.dataset.active);
  }
  const container = $('test-list');
  container.innerHTML = '';

  if (nodeids.length === 0) {
    const msg = mk('div', 'empty-state');
    msg.id = 'empty-state';
    msg.textContent = 'No tests found for the given args.';
    container.appendChild(msg);
    updateSummary();
    updateCommandPreview();
    return;
  }

  for (const nodeid of nodeids) {
    state.tests.set(nodeid, {
      selected: true, status: STATUS.IDLE, duration: null, longrepr: null, crash: null,
      line: lines[nodeid] || null,
    });
  }

  const groups = new Map();
  for (const nodeid of nodeids) {
    const file = nodeid.split('::')[0];
    if (!groups.has(file)) groups.set(file, []);
    groups.get(file).push(nodeid);
  }

  const frag = document.createDocumentFragment();
  for (const [file, ids] of groups) {
    frag.appendChild(buildFileGroup(file, ids));
  }
  container.appendChild(frag);
  if (state.sort !== 'default') applySort();

  recomputeTotals(); // all tests are IDLE → counters all zero, total = nodeids.length
  syncSelectAllCheckbox();
  updateCommandPreview();
}

function buildFileGroup(file, nodeids) {
  const group = mk('div', 'file-group');
  group.dataset.file = file;

  const header = mk('div', 'file-header');
  // Keyboard-focusable toggle; clicks anywhere on the header bubble to the same handler
  const toggle = mk('button', 'file-toggle');
  toggle.type  = 'button';
  toggle.setAttribute('aria-expanded', 'true');
  const arrow  = mk('span', 'group-arrow', '▾');
  const name   = mk('span', 'file-name', file);
  toggle.append(arrow, name);
  const stats  = mk('span', 'file-stats');
  const count  = mk('span', 'file-count', String(nodeids.length));

  const openBtn = mk('button', 'file-open-btn');
  openBtn.type  = 'button';
  openBtn.title = `Open in ${EDITORS[state.editor]?.name || 'editor'}`;
  openBtn.addEventListener('click', e => {
    e.stopPropagation();
    openInEditor(file);
  });

  // Selects/deselects the file's visible tests (same rule as "All")
  const fileChk = document.createElement('input');
  fileChk.type      = 'checkbox';
  fileChk.className = 'file-check';
  fileChk.checked   = true;
  fileChk.title     = 'Select all tests in this file';
  fileChk.setAttribute('aria-label', `Select all tests in ${file}`);
  fileChk.addEventListener('click', e => e.stopPropagation()); // don't collapse the group
  fileChk.addEventListener('change', () => {
    setSelected(nodeids.filter(id => !rowEl(id).hidden), fileChk.checked);
  });

  header.append(fileChk, toggle, stats, count, openBtn);
  header.addEventListener('click', () => setGroupCollapsed(group, !body.hidden));
  group.appendChild(header);

  const body = mk('div', 'group-body');
  for (const nodeid of nodeids) body.appendChild(buildTestRow(nodeid));
  group.appendChild(body);

  state.groups.set(file, { el: group, body, stats, check: fileChk, ids: nodeids });
  return group;
}

function setGroupCollapsed(group, collapsed) {
  group.querySelector('.group-body').hidden = collapsed;
  group.querySelector('.group-arrow').textContent = collapsed ? '▸' : '▾';
  group.querySelector('.file-toggle').setAttribute('aria-expanded', String(!collapsed));
}

function setAllGroupsCollapsed(collapsed) {
  for (const g of state.groups.values()) setGroupCollapsed(g.el, collapsed);
}

function fileOf(nodeid) {
  return nodeid.split('::')[0];
}

function updateFileStats(file) {
  const g = state.groups.get(file);
  if (!g) return;
  const n = { passed: 0, failed: 0, skipped: 0 };
  for (const id of g.ids) {
    const s = state.tests.get(id)?.status;
    if (s in n) n[s]++;
  }
  g.stats.textContent = '';
  for (const [status, sym] of [['passed', '✓'], ['failed', '✗'], ['skipped', '–']]) {
    if (n[status]) {
      const badge = mk('span', `fs fs-${status}`, `${sym} ${n[status]}`);
      badge.title = `${n[status]} ${status}`;
      g.stats.appendChild(badge);
    }
  }
  g.el.dataset.failed = n.failed > 0;
}

function buildTestRow(nodeid) {
  const row = mk('div', 'test-row');
  row.dataset.nodeid = nodeid;
  row.dataset.status = STATUS.IDLE;

  const chk = document.createElement('input');
  chk.type      = 'checkbox';
  chk.className = 'test-check';
  chk.checked   = true;
  chk.addEventListener('change', () => {
    state.tests.get(nodeid).selected = chk.checked;
    syncSelectAllCheckbox();
    updateCommandPreview();
  });

  const dot  = mk('span', 'status-dot');

  // Strip the file prefix; replace :: separators (class › method) for readability
  const parts    = nodeid.split('::');
  const nameText = (parts.length > 1 ? parts.slice(1) : parts).join(' › ');
  const nameEl   = mk('span', 'test-name');
  nameEl.title   = nodeid;
  // Dim the parametrize id ("test_add[1-2-3]") so the test names line up
  const lastSep  = nameText.lastIndexOf(' › ');
  const bracket  = nameText.indexOf('[', lastSep < 0 ? 0 : lastSep);
  if (bracket > 0 && nameText.endsWith(']')) {
    nameEl.append(nameText.slice(0, bracket), mk('span', 'test-params', nameText.slice(bracket)));
  } else {
    nameEl.textContent = nameText;
  }

  const dur = mk('span', 'test-duration');

  const expandBtn = mk('button', 'expand-btn', '▾');
  expandBtn.hidden = true;
  expandBtn.title  = 'Show error detail';
  expandBtn.addEventListener('click', e => { e.stopPropagation(); toggleLongrepr(nodeid, row); });

  // Jump to the test definition (line comes from collection)
  const line    = state.tests.get(nodeid)?.line;
  const openBtn = mk('button', 'file-open-btn row-open-btn');
  openBtn.type  = 'button';
  openBtn.title = `Open in ${EDITORS[state.editor]?.name || 'editor'}`;
  openBtn.addEventListener('click', e => {
    e.stopPropagation();
    openInEditor(fileOf(nodeid), line);
  });

  row.append(chk, dot, nameEl, dur, expandBtn, openBtn);
  state.rows.set(nodeid, row);
  return row;
}

function rowEl(nodeid) {
  return state.rows.get(nodeid) || null;
}

function refreshRow(nodeid) {
  const row = rowEl(nodeid);
  if (!row) return;
  const t = state.tests.get(nodeid);
  if (!t) return;

  row.dataset.status = t.status;

  const dur = row.querySelector('.test-duration');
  dur.textContent = t.duration != null ? t.duration.toFixed(2) + 's' : '';

  const expandBtn = row.querySelector('.expand-btn');
  expandBtn.hidden = !(t.longrepr && t.status === STATUS.FAILED);

  markFileStatsDirty(fileOf(nodeid));
}

// File badges are recounted at most once per frame, not once per test event
const dirtyFiles = new Set();
let fileStatsRaf = null;

function markFileStatsDirty(file) {
  dirtyFiles.add(file);
  if (fileStatsRaf != null) return;
  fileStatsRaf = requestAnimationFrame(() => {
    fileStatsRaf = null;
    for (const f of dirtyFiles) updateFileStats(f);
    dirtyFiles.clear();
  });
}

function displayPath(absPath) {
  // Show paths inside the project relative to it, like pytest does
  const cwd  = state.cwd.replace(/\\/g, '/').replace(/\/$/, '');
  const path = absPath.replace(/\\/g, '/');
  return cwd && path.startsWith(cwd + '/') ? path.slice(cwd.length + 1) : path;
}

function toggleLongrepr(nodeid, row) {
  // Remove existing detail if present (toggle off)
  const existing = row.nextElementSibling;
  if (existing && existing.classList.contains('longrepr-detail')) {
    existing.remove();
    row.querySelector('.expand-btn').textContent = '▾';
    return;
  }
  const t = state.tests.get(nodeid);
  if (!t || !t.longrepr) return;

  const detail = mk('div', 'longrepr-detail');
  if (t.crash && t.crash.path) {
    const { path, line } = t.crash;
    const jump = mk('button', 'crash-link', `↗ ${displayPath(path)}:${line}`);
    jump.type  = 'button';
    jump.title = `Open failing line in ${EDITORS[state.editor]?.name || 'editor'}`;
    jump.addEventListener('click', () => openInEditor(path, line));
    detail.appendChild(jump);
  }
  const pre = mk('pre', 'longrepr-text', stripAnsi(t.longrepr));
  detail.appendChild(pre);
  row.insertAdjacentElement('afterend', detail);
  row.querySelector('.expand-btn').textContent = '▴';
}

// ── Sort ──────────────────────────────────────────────────────────
function applySort() {
  // 'duration': slowest files first, slowest tests first within each file.
  // 'default': collection order. Open error details travel with their row.
  const byDuration = state.sort === 'duration';
  const dur = id => state.tests.get(id)?.duration ?? -1;
  const fileDur = g => g.ids.reduce((sum, id) => sum + Math.max(0, dur(id)), 0);

  const groups = [...state.groups.values()];
  for (const g of groups) {
    const ids = byDuration ? [...g.ids].sort((a, b) => dur(b) - dur(a)) : g.ids;
    for (const id of ids) {
      const row  = rowEl(id);
      const next = row.nextElementSibling;
      const detail = next && next.classList.contains('longrepr-detail') ? next : null;
      g.body.appendChild(row);
      if (detail) g.body.appendChild(detail);
    }
  }
  if (byDuration) groups.sort((a, b) => fileDur(b) - fileDur(a));
  const container = $('test-list');
  for (const g of groups) container.appendChild(g.el);
}

// ── Summary counters ──────────────────────────────────────────────
function recomputeTotals() {
  // Counters reflect the CURRENT status of every test in the list. They
  // accumulate across runs (e.g. test A passed in run 1, test B failed in
  // run 2 → "1 passed · 1 failed") and only fully reset on Fetch Tests.
  const tot = { total: state.tests.size, passed: 0, failed: 0, skipped: 0, running: 0 };
  for (const [, t] of state.tests) {
    if      (t.status === STATUS.PASSED)  tot.passed++;
    else if (t.status === STATUS.FAILED)  tot.failed++;
    else if (t.status === STATUS.SKIPPED) tot.skipped++;
    else if (t.status === STATUS.RUNNING) tot.running++;
  }
  state.totals = tot;
  updateSummary();
}

function updateSummary() {
  const { total, passed, failed, skipped } = state.totals;
  $('cnt-total').textContent   = `${total || 0} tests`;
  $('cnt-passed').textContent  = `${passed  || 0} passed`;
  $('cnt-failed').textContent  = `${failed  || 0} failed`;
  $('cnt-skipped').textContent = `${skipped || 0} skipped`;
  $('cnt-failed').dataset.nonzero = (failed || 0) > 0;
  updateRerunFailedButton();
}

function failedNodeids() {
  return [...state.tests.entries()]
    .filter(([, t]) => t.status === STATUS.FAILED)
    .map(([id]) => id);
}

function updateRerunFailedButton() {
  const n   = state.totals.failed || 0;
  const btn = $('btn-rerun-failed');
  btn.disabled    = state.running || n === 0;
  btn.textContent = n ? `↻  Re-run failed (${n})` : '↻  Re-run failed';
}

// ── Select-all checkbox ───────────────────────────────────────────
function visibleNodeids() {
  return [...document.querySelectorAll('.test-row')]
    .filter(r => !r.hidden)
    .map(r => r.dataset.nodeid);
}

function syncSelectAllCheckbox() {
  // "Select all" reflects only the currently-visible tests, so toggling it
  // while a filter is active selects/deselects only what the user can see.
  const visible = visibleNodeids();
  const sel     = visible.filter(id => state.tests.get(id)?.selected).length;
  const sa      = $('select-all');
  sa.checked       = visible.length > 0 && sel === visible.length;
  sa.indeterminate = sel > 0 && sel < visible.length;

  // Per-file checkboxes follow the same visible-only rule
  for (const g of state.groups.values()) {
    const ids = g.ids.filter(id => !rowEl(id).hidden);
    const n   = ids.filter(id => state.tests.get(id)?.selected).length;
    g.check.checked       = ids.length > 0 && n === ids.length;
    g.check.indeterminate = n > 0 && n < ids.length;
  }
}

function setSelected(nodeids, checked) {
  for (const id of nodeids) {
    state.tests.get(id).selected = checked;
    rowEl(id).querySelector('.test-check').checked = checked;
  }
  syncSelectAllCheckbox();
  updateCommandPreview();
}

// ── Command preview ───────────────────────────────────────────────
function stripKeywordFilters(argsStr) {
  // Mirror server-side _strip_keyword_filters: remove -k / -m and their values.
  const parts  = argsStr.trim().split(/\s+/);
  const result = [];
  let i = 0;
  while (i < parts.length) {
    const p = parts[i];
    if (p === '-k' || p === '-m') { i += 2; }          // skip flag + value
    else if (p.startsWith('-k=') || p.startsWith('-m=')) { i += 1; }
    else { result.push(p); i++; }
  }
  return result.join(' ');
}

function updateCommandPreview() {
  if (state.tests.size === 0) {
    $('command-text').textContent = 'pytest -p pytest_web.plugin';
    return;
  }
  const selected = [...state.tests.entries()]
    .filter(([, t]) => t.selected)
    .map(([id]) => id);

  const rawArgs = $('args').value.trim();
  const args    = stripKeywordFilters(rawArgs);  // -k/-m stripped for run
  const workers = +$('workers').value;
  let preview   = 'pytest';

  if (selected.length === 0) {
    preview += ' (no tests selected)';
  } else if (selected.length === state.tests.size) {
    // All selected — just show the args (less noise)
    if (args) preview += ' ' + args;
  } else if (selected.length <= 3) {
    preview += ' ' + selected.join(' ');
    if (args) preview += ' ' + args;
  } else {
    preview += ` [${selected.length} of ${state.tests.size} tests selected]`;
    if (args) preview += ' ' + args;
  }

  if (workers > 1) preview += ` -n ${workers}`;
  $('command-text').textContent = preview;
}

// ── Filter ────────────────────────────────────────────────────────
function rowMatchesFilters(row) {
  const nodeid = row.dataset.nodeid;
  // Text filter
  if (state.textFilter && !nodeid.toLowerCase().includes(state.textFilter)) return false;
  // Status filter — read from state (authoritative), NOT from row.dataset.status (stale DOM)
  if (state.statusFilter !== 'all') {
    const t = state.tests.get(nodeid);
    if (!t) return false;
    // Always show the currently-executing test regardless of active filter
    if (t.status === STATUS.RUNNING) return true;
    if (t.status !== state.statusFilter) return false;
  }
  return true;
}

function applyFilter() {
  for (const row of document.querySelectorAll('.test-row')) {
    row.hidden = !rowMatchesFilters(row);
  }
  for (const group of document.querySelectorAll('.file-group')) {
    const visible = [...group.querySelectorAll('.test-row')].some(r => !r.hidden);
    group.hidden = !visible;
  }
  syncSelectAllCheckbox();
}

function setStatusFilter(next) {
  // Click same filter again → reset to 'all'
  state.statusFilter = (state.statusFilter === next) ? 'all' : next;
  for (const el of document.querySelectorAll('.cnt')) {
    el.dataset.active = (el.dataset.filter === state.statusFilter) ? 'true' : 'false';
    el.setAttribute('aria-pressed', el.dataset.active);
  }
  applyFilter();
}

// ── Env vars ──────────────────────────────────────────────────────
function stripQuotes(s) {
  s = s.trim();
  if (s.length >= 2 && ((s[0] === '"' && s.endsWith('"')) || (s[0] === "'" && s.endsWith("'")))) {
    return s.slice(1, -1);
  }
  return s;
}

function renderEnvVars() {
  const list = $('env-list');
  list.innerHTML = '';
  updateOptionsHint();

  if (state.envVars.length === 0) return;

  const header = mk('div', 'env-col-header');
  header.innerHTML =
    '<span class="env-col-label">Name</span>' +
    '<span class="env-col-label">Value</span>' +
    '<span class="env-col-label-rm"></span>';
  list.appendChild(header);

  state.envVars.forEach((ev, i) => {
    const row = mk('div', 'env-row');

    const keyInput       = mk('input');
    keyInput.type        = 'text';
    keyInput.className   = 'env-key';
    keyInput.placeholder = 'VARIABLE_NAME';
    keyInput.value       = ev.k;
    keyInput.autocomplete = 'off';
    keyInput.spellcheck   = false;
    keyInput.addEventListener('input', () => {
      // Save raw value while typing; split only when done (blur/paste).
      state.envVars[i].k = keyInput.value;
      savePrefs();
    });
    const trySplitKey = () => {
      const raw = keyInput.value;
      const eq  = raw.indexOf('=');
      if (eq > 0) {
        // User typed or pasted "NAME=value" into the name field — split it
        state.envVars[i].k = raw.slice(0, eq).trim();
        // Only overwrite value if it is currently empty
        if (!state.envVars[i].v) {
          state.envVars[i].v = stripQuotes(raw.slice(eq + 1));
        }
        savePrefs();
        renderEnvVars();
        return;
      }
      state.envVars[i].k = raw.trim();
      savePrefs();
    };
    keyInput.addEventListener('blur',  trySplitKey);
    keyInput.addEventListener('paste', () => setTimeout(trySplitKey, 0));

    const valInput        = mk('input');
    valInput.type         = 'text';
    valInput.className    = 'env-val';
    valInput.placeholder  = 'value';
    valInput.value        = ev.v;
    valInput.autocomplete = 'off';
    valInput.spellcheck   = false;
    valInput.addEventListener('input', () => {
      state.envVars[i].v = valInput.value;
      savePrefs();
    });
    valInput.addEventListener('blur', () => {
      // Strip accidental surrounding quotes — shell quotes are not needed here
      const clean = stripQuotes(valInput.value);
      state.envVars[i].v = clean;
      valInput.value = clean;
      savePrefs();
    });

    const rm = mk('button', 'btn btn-ghost btn-xs env-rm', '✕');
    rm.title = 'Remove';
    rm.addEventListener('click', () => { state.envVars.splice(i, 1); renderEnvVars(); savePrefs(); });

    row.append(keyInput, valInput, rm);
    list.appendChild(row);
  });
}

// ── Log panel ─────────────────────────────────────────────────────
// Lines arrive in batches from the server and are rendered at most once per
// animation frame. Only the newest LOG_MAX_DOM_LINES stay in the DOM — the
// full output is always available via Download.
function onLogBatch(msg) {
  if (!state.log.enabled) return;
  const log = state.log;
  log.received += msg.lines.length + (msg.dropped || 0);
  if (msg.dropped) {
    log.pending.push(['meta', `… ${msg.dropped} lines skipped (too fast to display) — download the full log`]);
  }
  for (const entry of msg.lines) log.pending.push(entry);
  // rAF doesn't fire in background tabs — don't let the backlog grow unbounded
  if (log.pending.length > LOG_MAX_DOM_LINES) {
    log.pending.splice(0, log.pending.length - LOG_MAX_DOM_LINES);
  }
  if (!state.logOpen && msg.lines.some(([stream]) => stream === 'stderr')) openLog();
  if (log.rafId == null) log.rafId = requestAnimationFrame(flushLog);
}

function flushLog() {
  const log = state.log;
  log.rafId = null;
  const pre   = $('log-output');
  const batch = log.pending;
  log.pending = [];
  if (!batch.length) return;

  // Follow new output only if the user hasn't scrolled up to read something
  const atBottom = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 24;

  const frag = document.createDocumentFragment();
  for (const [stream, line] of batch) {
    frag.appendChild(mk('span', `log-line log-${stream}`, stripAnsi(line) + '\n'));
  }
  pre.appendChild(frag);
  for (let excess = pre.childElementCount - LOG_MAX_DOM_LINES; excess > 0; excess--) {
    pre.firstChild.remove();
  }

  if (atBottom) pre.scrollTop = pre.scrollHeight;
  updateLogCount();
}

function clearLog() {
  const log = state.log;
  if (log.rafId != null) cancelAnimationFrame(log.rafId);
  log.rafId    = null;
  log.pending  = [];
  log.received = 0;
  $('log-output').textContent = '';
  updateLogCount();
}

function updateLogCount() {
  const shown = $('log-output').childElementCount;
  let text = '';
  if (!state.log.enabled) {
    text = '— live output off';
  } else if (state.log.received) {
    text = `(${state.log.received.toLocaleString()} lines`;
    if (state.log.received > shown) text += `, showing last ${shown.toLocaleString()}`;
    text += ')';
  }
  $('log-line-count').textContent = text;
  $('btn-log-download').hidden = !state.log.available;
}

function setLiveLogs(enabled) {
  state.log.enabled = enabled;
  if (!enabled) clearLog();
  sendLogSubscription();
  savePrefs();
  updateLogCount();
}

function sendLogSubscription() {
  // Muted clients get no log lines from the server at all — not just hidden ones
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: 'subscribe', logs: state.log.enabled }));
  }
}

function openLog() {
  setLogOpen(true);
}

function setLogOpen(open) {
  state.logOpen              = open;
  $('log-output').hidden     = !open;
  $('log-resize').hidden     = !open;
  $('log-arrow').textContent = open ? '▾' : '▸';
  $('log-toggle').setAttribute('aria-expanded', String(open));
}

function initLogResize() {
  // Drag the strip above the log header; the test list takes the remaining space
  const handle = $('log-resize');
  const out    = $('log-output');
  try {
    const saved = +localStorage.getItem('pw.logHeight');
    if (saved) out.style.height = `${saved}px`;
  } catch (_) {}

  handle.addEventListener('pointerdown', e => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const startH = out.getBoundingClientRect().height;
    const maxH   = window.innerHeight * 0.7;
    const move = ev => {
      out.style.height = `${Math.min(maxH, Math.max(60, startH + startY - ev.clientY))}px`;
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      try { localStorage.setItem('pw.logHeight', String(Math.round(out.getBoundingClientRect().height))); } catch (_) {}
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up, { once: true });
  });
}

// ── Clipboard ─────────────────────────────────────────────────────
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    // navigator.clipboard is missing on plain-http non-localhost pages
    // (e.g. --host 0.0.0.0 opened by IP) — fall back to the legacy copy command
    const ta = mk('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) {}
    ta.remove();
    return ok;
  }
}

// ── Toast ─────────────────────────────────────────────────────────
// Short confirmation in the top-right corner that fades out by itself
let toastTimer = null;

function showToast(message, kind = 'success') {
  const el = $('toast');
  el.textContent  = (kind === 'error' ? '✕  ' : '✓  ') + message;
  el.dataset.kind = kind;
  el.hidden = false;
  // Restart the fade-in if it's already showing (e.g. copy clicked twice)
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
    toastTimer = setTimeout(() => { el.hidden = true; }, 200);
  }, 2000);
}

// ── Error banner ──────────────────────────────────────────────────
function showError(msg) {
  let banner = $('error-banner');
  if (!banner) {
    banner    = mk('div', 'error-banner');
    banner.id = 'error-banner';
    banner.setAttribute('role', 'alert');
    const text  = mk('span', 'error-text');
    const close = mk('button', 'error-close', '✕');
    close.type  = 'button';
    close.title = 'Dismiss';
    close.setAttribute('aria-label', 'Dismiss error');
    close.addEventListener('click', hideError);
    banner.append(text, close);
    $('test-list').before(banner);
  }
  banner.querySelector('.error-text').textContent = msg;
  banner.hidden = false;
}

function hideError() {
  const b = $('error-banner');
  if (b) b.hidden = true;
}

// ── API calls ─────────────────────────────────────────────────────
async function fetchTests() {
  const btn = $('btn-fetch');
  btn.disabled    = true;
  btn.textContent = 'Fetching…';
  hideError();

  try {
    const res  = await fetch('/discover', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ args: $('args').value.trim() }),
    });
    const data = await res.json();
    if (data.cwd) state.cwd = data.cwd;

    if (data.error) {
      showError('Collection failed:\n\n' + data.error);
      buildTestList([]);
    } else {
      buildTestList(data.nodeids || [], data.lines || {});
    }
    savePrefs();
  } catch (e) {
    showError('Could not reach server: ' + e.message);
  } finally {
    btn.disabled    = false;
    btn.textContent = 'Fetch Tests';
  }
}

async function runSelected() {
  // Only run tests that are BOTH checked AND currently visible under the
  // active filter — so filtering to "Failed" and unchecking some lets the
  // user re-run a focused subset without dragging hidden checked tests in.
  const visible  = new Set(visibleNodeids());
  const selected = [...state.tests.entries()]
    .filter(([id, t]) => t.selected && visible.has(id))
    .map(([id]) => id);

  if (selected.length === 0) { showError('No tests selected.'); return; }
  await startRun(selected);
}

async function rerunFailed() {
  // Runs every failed test, regardless of checkboxes or the active filter
  const ids = failedNodeids();
  if (ids.length) await startRun(ids);
}

async function startRun(nodeids) {
  hideError();

  const envObj = {};
  for (const { k, v } of state.envVars) {
    const key = k.trim();
    if (key) envObj[key] = stripQuotes((v || '').trim());
  }

  // Set before the request so session_start (which may race the response) knows the run's tests
  state.run.ids = new Set(nodeids);
  try {
    const res = await fetch('/run', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        nodeids,
        workers: +$('workers').value,
        args:    $('args').value.trim(),
        env:     envObj,
      }),
    });

    if (res.status === 409) {
      state.run.ids = new Set();
      showError('A run is already in progress.');
      return;
    }
    const data = await res.json();
    if (data.command) $('command-text').textContent = data.command;
    // Flip UI immediately — cancel must work even if the WS webhook is delayed or dropped
    state.runId = data.run_id || null;
    setRunningUI(true);
    savePrefs();
  } catch (e) {
    state.run.ids = new Set();
    showError('Failed to start run: ' + e.message);
  }
}

async function cancelRun() {
  try { await fetch('/cancel', { method: 'POST' }); } catch (_) {}
}

// ── UI state ──────────────────────────────────────────────────────
function setRunningUI(running) {
  state.running               = running;
  $('btn-run').disabled       = running;
  $('btn-cancel').disabled    = !running;
  $('btn-fetch').disabled     = running;
  $('btn-run').textContent    = running ? '⏳  Running…' : '▶  Run Selected';
  updateRerunFailedButton();
}

// ── Param builder ─────────────────────────────────────────────────
async function loadProjectOptions() {
  // Fetch project-specific pytest options (from conftest / plugins) and inject
  // them as a "Project Options" optgroup so the dropdown reflects what's
  // actually available in the user's project, not just the pytest defaults.
  let opts = [];
  try {
    const res  = await fetch('/options');
    const data = await res.json();
    opts = data.options || [];
  } catch (_) { return; }

  if (!opts.length) return;

  const select  = $('param-select');
  // Drop any existing Project Options group (in case of re-fetch)
  select.querySelectorAll('optgroup[data-project="1"]').forEach(g => g.remove());

  // Skip options already present in the static dropdown so we don't duplicate
  const existing = new Set(
    [...select.querySelectorAll('option')].map(o => o.value)
  );
  const fresh = opts.filter(o => !existing.has(o.name));
  if (!fresh.length) return;

  const group = document.createElement('optgroup');
  group.label = 'Project Options';
  group.dataset.project = '1';
  for (const o of fresh) {
    const opt = document.createElement('option');
    opt.value = o.name;
    opt.dataset.type = o.type;
    if (o.type === 'value') opt.dataset.ph = 'value';
    opt.textContent = o.name;
    group.appendChild(opt);
  }
  select.appendChild(group);
}

// ── Searchable param picker ───────────────────────────────────────
// The hidden <select> stays the source of truth (project options are added
// to it by loadProjectOptions); this input + list only make it searchable.
const squash = s => s.replace(/\s+/g, ' ').trim();

function paramParts(opt) {
  // "-k   keyword filter" → { flag: "-k", desc: "keyword filter" }
  const label = squash(opt.textContent);
  const desc  = label.startsWith(opt.value) ? label.slice(opt.value.length).trim() : '';
  return { flag: opt.value, desc, label };
}

function withMatch(text, q) {
  // Text node(s) with the first case-insensitive match of q wrapped in <mark>
  const i = q ? text.toLowerCase().indexOf(q) : -1;
  if (i < 0) return [text];
  return [text.slice(0, i), mk('mark', '', text.slice(i, i + q.length)), text.slice(i + q.length)];
}

function initParamCombo() {
  const input  = $('param-search');
  const list   = $('param-list');
  const select = $('param-select');
  let items  = [];  // [{ opt, el }] currently listed
  let active = -1;

  const showSelected = () => {
    const opt = select.selectedOptions[0];
    input.value = opt ? paramParts(opt).label : '';
  };

  const setActive = i => {
    items[active]?.el.classList.remove('active');
    active = i;
    const item = items[i];
    if (item) {
      item.el.classList.add('active');
      item.el.scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', item.el.id);
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  };

  const render = query => {
    const q = query.trim().toLowerCase();
    list.textContent = '';
    items  = [];
    active = -1;
    for (const group of select.querySelectorAll('optgroup')) {
      const matches = [...group.querySelectorAll('option')]
        .filter(o => !q || paramParts(o).label.toLowerCase().includes(q));
      if (!matches.length) continue;
      const header = mk('li', 'param-group', group.label);
      header.setAttribute('role', 'presentation');
      list.appendChild(header);
      for (const opt of matches) {
        const { flag, desc } = paramParts(opt);
        const el = mk('li', 'param-item');
        el.id = `param-opt-${items.length}`;
        el.setAttribute('role', 'option');
        const flagEl = mk('span', 'param-flag');
        const descEl = mk('span', 'param-desc');
        flagEl.append(...withMatch(flag, q));
        descEl.append(...withMatch(desc, q));
        el.append(flagEl, descEl);
        const index = items.length;
        // mousedown (not click) so the input keeps focus and doesn't close the list first
        el.addEventListener('mousedown', e => { e.preventDefault(); choose(opt); });
        el.addEventListener('mousemove', () => { if (active !== index) setActive(index); });
        items.push({ opt, el });
        list.appendChild(el);
      }
    }
    if (!items.length) list.appendChild(mk('li', 'param-empty', 'No matching params'));
    const current = items.findIndex(it => it.opt === select.selectedOptions[0]);
    setActive(q ? 0 : Math.max(current, 0));
  };

  const open = () => {
    if (!list.hidden) return;
    // Start from an empty query; the current choice stays visible as the placeholder
    input.placeholder = input.value;
    input.value = '';
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    render('');
  };

  const close = () => {
    if (list.hidden) return;
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    showSelected();
  };

  const choose = opt => {
    opt.selected = true;
    select.dispatchEvent(new Event('change'));
    close();
    // Next step: type the value, or (for flags) press Enter to add
    (opt.dataset.type === 'flag' ? $('btn-add-param') : $('param-value')).focus();
  };

  input.addEventListener('focus', open);
  input.addEventListener('click', open);
  input.addEventListener('blur', close);
  input.addEventListener('input', () => { open(); render(input.value); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.hidden) return open();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive(Math.min(items.length - 1, Math.max(0, active + step)));
    } else if (e.key === 'Enter' && !hasModifier(e)) {
      e.preventDefault();
      if (!list.hidden && items[active]) choose(items[active].opt);
    } else if (e.key === 'Escape' && !list.hidden) {
      e.preventDefault(); // close the list only — don't let Esc cancel a run
      close();
    }
  });

  showSelected();
}

function syncParamValueInput() {
  const opt      = $('param-select').selectedOptions[0];
  const isFlag   = opt && opt.dataset.type === 'flag';
  const valInput = $('param-value');
  valInput.disabled    = isFlag;
  valInput.placeholder = isFlag ? '(no value needed)' : (opt && opt.dataset.ph) || 'value';
  if (isFlag) valInput.value = '';
}

function addParam() {
  const opt    = $('param-select').selectedOptions[0];
  if (!opt) return;
  const isFlag = opt.dataset.type === 'flag';
  const name   = opt.value;
  const value  = $('param-value').value.trim();

  if (!isFlag && !value) {
    $('param-value').focus();
    return;
  }

  // Quote value if it contains spaces
  const safeVal  = value.includes(' ') ? `"${value}"` : value;
  const addition = isFlag ? name : `${name} ${safeVal}`;

  const bar   = $('args');
  bar.value   = bar.value.trim() ? bar.value.trimEnd() + ' ' + addition : addition;
  if (!isFlag) $('param-value').value = '';
  bar.focus();
  updateCommandPreview();
  savePrefs();
}

// ── Allure report ─────────────────────────────────────────────────
async function loadAllureStatus() {
  try {
    const res  = await fetch('/allure/status');
    const data = await res.json();
    state.allure.available    = data.available;
    state.allure.detectedDir  = data.detected_dir || '';
    state.allure.serving      = data.serving;
    // Pre-fill dir input from detection only if user hasn't set one
    if (!$('allure-dir').value && state.allure.detectedDir) {
      $('allure-dir').value = state.allure.detectedDir;
    }
    updateAllureUI();
  } catch (_) {}
}

function updateAllureUI() {
  const btn    = $('btn-allure-open');
  const stopBtn = $('btn-allure-stop');
  const urlEl  = $('allure-url');

  $('allure-bar').hidden = !state.allure.available;
  if (!state.allure.available) {
    btn.disabled  = true;
    btn.title     = 'allure command not found on PATH';
    stopBtn.hidden = true;
    urlEl.hidden   = true;
    return;
  }

  const hasDir = !!($('allure-dir').value.trim() || state.allure.detectedDir);
  btn.disabled   = state.allure.loading || !hasDir;
  btn.title      = hasDir ? '' : 'Enter the allure results directory';
  btn.textContent = state.allure.loading ? 'Generating…' : 'Open Report';
  stopBtn.hidden  = !state.allure.serving;

  if (state.allure.url) {
    urlEl.hidden      = false;
    urlEl.href        = state.allure.url;
    urlEl.textContent = state.allure.url;
  } else {
    urlEl.hidden = true;
  }
}

async function openAllureReport() {
  const dir = $('allure-dir').value.trim() || state.allure.detectedDir;
  if (!dir) return;

  state.allure.loading = true;
  state.allure.url     = null;
  hideError();
  updateAllureUI();

  try {
    const res  = await fetch('/allure/open', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ results_dir: dir }),
    });
    const data = await res.json();
    if (!res.ok) { showError('Allure: ' + (data.detail || 'Failed')); return; }

    state.allure.serving = true;
    state.allure.url     = data.url || null;
    localStorage.setItem('pw.allureDir', dir);
  } catch (e) {
    showError('Allure: ' + e.message);
  } finally {
    state.allure.loading = false;
    updateAllureUI();
  }
}

async function stopAllureReport() {
  try {
    await fetch('/allure/stop', { method: 'POST' });
  } catch (_) {}
  state.allure.serving = false;
  state.allure.url     = null;
  updateAllureUI();
}

// ── Event wiring ──────────────────────────────────────────────────
function initListeners() {
  $('btn-fetch').addEventListener('click', fetchTests);
  $('btn-run').addEventListener('click', runSelected);
  $('btn-rerun-failed').addEventListener('click', rerunFailed);
  $('btn-cancel').addEventListener('click', cancelRun);

  $('btn-collapse-all').addEventListener('click', () => setAllGroupsCollapsed(true));
  $('btn-expand-all').addEventListener('click', () => setAllGroupsCollapsed(false));
  $('sort-select').addEventListener('change', e => {
    state.sort = e.target.value;
    applySort();
    savePrefs();
  });

  // Plain Enter only — Ctrl/⌘+Enter is the global "run" shortcut
  $('args').addEventListener('keydown', e => { if (e.key === 'Enter' && !hasModifier(e)) fetchTests(); });
  $('args').addEventListener('input', updateCommandPreview);

  $('workers').addEventListener('input', () => { updateCommandPreview(); savePrefs(); });

  $('select-all').addEventListener('change', e => {
    // Toggle only the currently-visible tests, preserving selections of
    // hidden tests so switching filters doesn't lose prior state.
    setSelected(visibleNodeids(), e.target.checked);
  });

  $('filter').addEventListener('input', e => {
    state.textFilter = e.target.value.toLowerCase();
    applyFilter();
  });

  for (const el of document.querySelectorAll('.cnt[data-filter]')) {
    el.addEventListener('click', () => setStatusFilter(el.dataset.filter));
  }

  $('btn-add-env').addEventListener('click', () => {
    state.envVars.push({ k: '', v: '' });
    renderEnvVars();
  });

  $('options-panel').addEventListener('toggle', e => {
    try { localStorage.setItem('pw.optionsOpen', String(e.target.open)); } catch (_) {}
  });

  $('param-select').addEventListener('change', syncParamValueInput);
  initParamCombo();
  $('param-value').addEventListener('keydown', e => { if (e.key === 'Enter' && !hasModifier(e)) addParam(); });
  $('btn-add-param').addEventListener('click', addParam);
  syncParamValueInput();

  $('btn-copy').addEventListener('click', async () => {
    if (await copyText($('command-text').textContent)) {
      $('btn-copy').textContent = '✓';
      setTimeout(() => { $('btn-copy').textContent = '⎘'; }, 1400);
      showToast('pytest command copied to clipboard');
    } else {
      showToast("Couldn't copy — the browser blocked clipboard access", 'error');
    }
  });

  $('log-header').addEventListener('click', () => setLogOpen(!state.logOpen));
  // Controls sit inside the clickable header — don't let them toggle the panel
  $('log-controls').addEventListener('click', e => e.stopPropagation());
  $('log-live').addEventListener('change', e => setLiveLogs(e.target.checked));
  $('btn-log-clear').addEventListener('click', clearLog);

  $('btn-allure-open').addEventListener('click', openAllureReport);
  $('btn-allure-stop').addEventListener('click', stopAllureReport);
  $('allure-dir').addEventListener('input', () => {
    localStorage.setItem('pw.allureDir', $('allure-dir').value.trim());
    updateAllureUI();
  });
}

// ── Editor picker ─────────────────────────────────────────────────
const EDITORS = {
  vscode:      { name: 'VS Code',     iconClass: 'editor-icon-vscode' },
  cursor:      { name: 'Cursor',      iconClass: 'editor-icon-cursor' },
  pycharm:     { name: 'PyCharm',     iconClass: 'editor-icon-pycharm' },
  antigravity: { name: 'Antigravity', iconClass: 'editor-icon-antigravity' },
};

function setEditor(key) {
  if (!EDITORS[key]) key = 'vscode';
  state.editor = key;
  const e = EDITORS[key];
  $('editor-btn-name').textContent = e.name;
  $('editor-btn-icon').className   = 'editor-icon ' + e.iconClass;
  for (const opt of document.querySelectorAll('.editor-option')) {
    opt.dataset.active = (opt.dataset.editor === key) ? 'true' : 'false';
  }
  // Drives the per-file open-button icon via CSS attribute selector;
  // changing this updates every file row instantly without re-rendering.
  document.documentElement.dataset.editor = key;
  // Refresh tooltips on existing file-open buttons
  for (const btn of document.querySelectorAll('.file-open-btn')) {
    btn.title = `Open in ${e.name}`;
  }
  try { localStorage.setItem('pw.editor', key); } catch (_) {}
}

function loadEditor() {
  const saved = localStorage.getItem('pw.editor') || 'vscode';
  setEditor(saved);
}

function initEditorPicker() {
  const wrap = $('editor-picker');
  const btn  = $('editor-btn');
  const menu = $('editor-menu');
  if (!wrap || !btn || !menu) return;

  const close = () => {
    wrap.dataset.open = 'false';
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  };
  const open = () => {
    wrap.dataset.open = 'true';
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
  };

  btn.addEventListener('click', e => {
    e.stopPropagation();
    if (menu.hidden) open(); else close();
  });
  for (const opt of menu.querySelectorAll('.editor-option')) {
    opt.addEventListener('click', () => { setEditor(opt.dataset.editor); close(); });
  }
  document.addEventListener('click', e => {
    if (!menu.hidden && !wrap.contains(e.target)) close();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !menu.hidden) {
      e.preventDefault(); // this Esc closes the menu — don't also cancel a run
      close();
    }
  });
}

function buildEditorURL(absPath, line) {
  // Forward slashes work on Windows too for these schemes (vscode://file/C:/...).
  const path = absPath.replace(/\\/g, '/');
  const ln   = line || 1;
  switch (state.editor) {
    case 'cursor':      return `cursor://file/${path}:${ln}`;
    case 'antigravity': return `antigravity://file/${path}:${ln}`;
    case 'pycharm':     return `pycharm://open?file=${encodeURIComponent(path)}&line=${ln}`;
    case 'vscode':
    default:            return `vscode://file/${path}:${ln}`;
  }
}

function openInEditor(file, line) {
  if (!state.cwd) {
    showError('Cannot open file: project path is unknown. Fetch tests first.');
    return;
  }
  const path = String(file).replace(/\\/g, '/');
  // Failure locations arrive absolute (they may be outside the project)
  const abs  = /^(\/|[A-Za-z]:\/)/.test(path)
    ? path
    : `${state.cwd.replace(/\\/g, '/').replace(/\/$/, '')}/${path}`;
  const url  = buildEditorURL(abs, line);
  // Anchor click is the most reliable trigger for custom URL schemes
  const a = document.createElement('a');
  a.href = url;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

// ── Theme ─────────────────────────────────────────────────────────
const THEMES = ['light', 'dark', 'purple', 'pink', 'forest'];

function applyTheme(name, persist = true) {
  if (!THEMES.includes(name)) name = 'light';
  document.documentElement.dataset.theme = name;
  const sel = document.getElementById('theme-select');
  if (sel) sel.value = name;
  if (persist) try { localStorage.setItem('pw.theme', name); } catch (_) {}
}

function loadTheme() {
  // Until the user picks a theme, follow the OS light/dark setting
  let saved = null;
  try { saved = localStorage.getItem('pw.theme'); } catch (_) {}
  if (saved) return applyTheme(saved);
  const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  applyTheme(dark ? 'dark' : 'light', false);
}

function initThemeSwitcher() {
  const sel = document.getElementById('theme-select');
  if (sel) sel.addEventListener('change', () => applyTheme(sel.value));
}

// ── Keyboard shortcuts ────────────────────────────────────────────
//   Ctrl/⌘+Enter  run selected (works while typing)
//   Esc           cancel the running tests
//   /             focus the filter box
const IS_MAC  = /Mac|iPhone|iPad/.test(navigator.platform);
const MOD_KEY = IS_MAC ? '⌘' : 'Ctrl';

function hasModifier(e) {
  // Shift is excluded: on some layouts "/" itself needs Shift
  return e.ctrlKey || e.metaKey || e.altKey;
}

function isTypingTarget(el) {
  if (!el) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && el.type !== 'checkbox';
}

function initShortcuts() {
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing) return;
    const mod = IS_MAC ? e.metaKey : e.ctrlKey;

    if (e.key === 'Enter' && mod && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      if (!$('btn-run').disabled) runSelected();
      return;
    }
    // Esc and / must not steal keys from a text field
    if (isTypingTarget(document.activeElement)) return;

    if (e.key === 'Escape' && state.running) {
      e.preventDefault();
      cancelRun();
    } else if (e.key === '/' && !hasModifier(e)) {
      e.preventDefault();
      $('filter').focus();
      $('filter').select();
    }
  });

  // Advertise the shortcuts where people look for them
  $('btn-run').title    = `Run selected tests (${MOD_KEY}+Enter)`;
  $('btn-cancel').title = 'Cancel the run (Esc)';
  $('btn-run').setAttribute('aria-keyshortcuts', IS_MAC ? 'Meta+Enter' : 'Control+Enter');
  $('btn-cancel').setAttribute('aria-keyshortcuts', 'Escape');
  $('filter').setAttribute('aria-keyshortcuts', '/');
  $('mod-key').textContent = MOD_KEY;
}

// ── Boot ──────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  loadTheme();
  initThemeSwitcher();
  initEditorPicker();
  loadEditor();
  initListeners();
  initShortcuts();
  initLogResize();
  loadPrefs();
  updateTabStatus();
  initWS();
  loadProjectOptions();
  loadAllureStatus();
});
