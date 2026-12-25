'use strict';
/* PackageForge renderer by A.R.J. All system data is rendered with
   textContent; no package data ever becomes HTML. */
const api = window.packageForge;
const $ = sel => document.querySelector(sel);
const content = $('#content'), titleEl = $('#viewTitle'), subEl = $('#viewSub');

const VIEWS = [
  ['overview', 'Overview', 'Your packages at a glance'],
  ['installed', 'Installed', 'Every package on this system'],
  ['search', 'Search', 'Find available packages'],
  ['updates', 'Updates', 'Newer versions in local lists'],
  ['cleanup', 'Cleanup', 'Orphans, residual config, cache'],
  ['history', 'History', 'Recent package transactions'],
  ['guide', 'Guide', 'How PackageForge works'],
  ['pro', 'Pro & Sponsor', 'Planned, not active'],
];
let current = 'overview';
let historyStack = [];
let updatesBadge = null;
let renderSeq = 0; // stale async renders must not overwrite newer ones
let uiBusy = 0; // plan preview/execute in flight, reported to Back law
let pendingFocus = null; // control to refocus after an in-place re-render
const state = { installed: null, filter: { query: '', mark: 'all', sort: 'size-desc', shown: 150 },
  searchQuery: '', searchRows: null, updatesShown: 300, updatesData: null };

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = String(text);
  return node;
}
function btn(label, cls, onClick) {
  const b = el('button', 'btn ' + (cls || ''), label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}
function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}
function pill(text, cls) { return el('span', 'pill ' + (cls || 'dim'), text); }
let toastTimer = null;
function toast(message) {
  const t = $('#toast');
  t.textContent = message;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 4200);
}
function loading(label) {
  content.replaceChildren();
  const wrap = el('div', 'loading');
  wrap.append(el('div', 'spinner'), el('span', null, label || 'Loading…'));
  content.append(wrap);
}
function notice(text, cls) {
  const n = el('div', 'notice ' + (cls || ''));
  n.append(el('span', null, text));
  return n;
}
function card(heading, big, sub) {
  const c = el('div', 'card');
  c.append(el('h3', null, heading), el('div', 'big', big));
  if (sub) c.append(el('div', 'sub', sub));
  return c;
}
function listsFreshness(lists) {
  if (!lists || !lists.listCount)
    return 'Package lists are empty on this system. Refresh them in Updates before trusting search or update results.';
  if (!lists.newestMs) return `${lists.listCount} package list file(s) present.`;
  const days = Math.floor((Date.now() - lists.newestMs) / 86400000);
  const when = new Date(lists.newestMs).toLocaleString();
  return days >= 2
    ? `Package lists were last refreshed ${when} (${days} days ago). Refresh them in Updates for current results.`
    : `Package lists last refreshed ${when}.`;
}

/* ---- navigation ---- */
function buildNav() {
  const nav = $('#nav');
  nav.replaceChildren();
  for (const [id, label] of VIEWS) {
    const item = el('button', 'nav-item' + (id === current ? ' active' : ''));
    item.type = 'button';
    item.dataset.view = id;
    item.append(el('span', 'dot'), el('span', null, label));
    if (id === 'updates' && updatesBadge) item.append(el('span', 'badge', updatesBadge));
    item.addEventListener('click', () => navigate(id));
    nav.append(item);
  }
}
function navigate(view, push = true) {
  if (view === current && push) { closeDrawerOnNarrow(); return; }
  if (push && view !== current) historyStack.push(current);
  current = view;
  if (view === 'updates') state.updatesShown = 300; // first render cap, see packageTable
  const meta = VIEWS.find(v => v[0] === view);
  titleEl.textContent = meta[1]; subEl.textContent = meta[2];
  $('#backBtn').hidden = historyStack.length === 0;
  buildNav();
  closeDrawerOnNarrow();
  render();
}
function closeDrawerOnNarrow() {
  if (window.innerWidth <= 900) setDrawer(false);
}
function setDrawer(open) {
  const drawer = $('#drawer');
  if (window.innerWidth <= 900) {
    drawer.classList.toggle('open', open);
    drawer.classList.remove('closed');
    $('#scrim').hidden = !open;
  } else {
    drawer.classList.toggle('closed', !open);
    drawer.classList.remove('open');
    $('#scrim').hidden = true;
  }
  $('#menuBtn').setAttribute('aria-expanded', String(open));
}
let drawerOpen = window.innerWidth > 900;
$('#menuBtn').addEventListener('click', () => { drawerOpen = !drawerOpen; setDrawer(drawerOpen); });
$('#scrim').addEventListener('click', () => { drawerOpen = false; setDrawer(false); });
$('#backBtn').addEventListener('click', () => {
  const prev = historyStack.pop();
  if (prev) navigate(prev, false);
  $('#backBtn').hidden = historyStack.length === 0;
});
$('#refreshBtn').addEventListener('click', () => render(true));
window.addEventListener('resize', () => setDrawer(drawerOpen));

const reduceMotion = $('#reduceMotion'), largeText = $('#largeText');
function applyPrefs() {
  document.body.classList.toggle('reduced-motion', reduceMotion.checked);
  document.body.classList.toggle('large-text', largeText.checked);
  try {
    localStorage.setItem('packageforge-prefs', JSON.stringify(
      { reduceMotion: reduceMotion.checked, largeText: largeText.checked }));
  } catch {}
}
try {
  const prefs = JSON.parse(localStorage.getItem('packageforge-prefs') || '{}');
  reduceMotion.checked = Boolean(prefs.reduceMotion);
  largeText.checked = Boolean(prefs.largeText);
} catch {}
reduceMotion.addEventListener('change', applyPrefs);
largeText.addEventListener('change', applyPrefs);
applyPrefs();

/* ---- modal ---- */
let modalCleanup = null;
let modalLocked = false; // a plan is executing: Escape/backdrop must not dismiss it
function openModal(build) {
  closeModal();
  const back = el('div', 'modal-back');
  const modal = el('div', 'modal');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  back.append(modal);
  $('#modalRoot').append(back);
  const onKey = e => { if (e.key === 'Escape') closeModal(); };
  document.addEventListener('keydown', onKey);
  back.addEventListener('click', e => { if (e.target === back) closeModal(); });
  modalCleanup = () => document.removeEventListener('keydown', onKey);
  build(modal);
  const first = modal.querySelector('button, input');
  if (first) first.focus();
  return modal;
}
function closeModal() {
  if (modalLocked) return;
  $('#modalRoot').replaceChildren();
  if (modalCleanup) { modalCleanup(); modalCleanup = null; }
}

/* ---- plan confirmation flow ---- */
let planRequestInFlight = false;
async function requestPlan(action, packages) {
  // A double click must not start two simulations and orphan a plan.
  if (planRequestInFlight) { toast('A preview is already being built…'); return; }
  planRequestInFlight = true;
  uiBusy++;
  toast('Building preview and simulation…');
  let res;
  try { res = await api.planCreate(action, packages || []); }
  finally { planRequestInFlight = false; uiBusy--; }
  if (!res.ok) { showMessage('No plan created', res.error || 'The preview could not be built.'); return; }
  openModal(modal => {
    modal.append(el('h2', null, `Confirm: ${res.label}`));
    if (res.packages && res.packages.length)
      modal.append(el('p', null, `Package(s): ${res.packages.join(', ')}`));
    for (const warning of res.warnings || []) modal.append(notice(warning));
    if (res.simulation) {
      const s = res.simulation;
      if (s.summary)
        modal.append(el('p', null,
          `Simulation: ${s.summary.upgraded} upgraded, ${s.summary.newlyInstalled} newly installed, ` +
          `${s.summary.toRemove} to remove, ${s.summary.notUpgraded} not upgraded.`));
      const list = el('div', 'list');
      // Render at most 200 rows; the full change set is in the summary
      // counts above and is re-checked in the main process before running.
      const rows = [
        ...s.install.map(row => `Install ${row.name}${row.toVersion ? ' ' + row.toVersion : ''}` +
          (row.fromVersion ? ` (replacing ${row.fromVersion})` : '')),
        ...s.remove.map(row => `Remove ${row.name}${row.fromVersion ? ' ' + row.fromVersion : ''}`),
      ];
      for (const text of rows.slice(0, 200)) list.append(el('div', null, text));
      if (rows.length > 200)
        list.append(el('div', null, `…and ${rows.length - 200} more package change(s) in the counts above.`));
      if (!rows.length)
        list.append(el('div', null, 'Simulation lists no package changes.'));
      modal.append(list);
    }
    if (res.cacheInfo)
      modal.append(el('p', null,
        `Cache currently holds ${res.cacheInfo.fileCount} downloaded package file(s), ${formatBytes(res.cacheInfo.totalBytes)}.`));
    modal.append(el('p', null, 'Exact command that will run after you confirm:'));
    modal.append(el('pre', 'cmd', res.command));
    if (!res.pkexecAvailable) {
      modal.append(notice(
        'The system administrator prompt (pkexec) is not available here, so PackageForge ' +
        'cannot run this change itself and will not use a silent privileged command. ' +
        'If you agree with the preview, run this exact command in a terminal:', 'red'));
      modal.append(el('pre', 'cmd', 'sudo ' + res.terminalCommand));
    } else {
      modal.append(el('p', 'sub',
        'Confirming opens the system administrator prompt. PackageForge never sees your password. ' +
        'This preview expires in five minutes and can be used once.'));
    }
    const confirmLabel = el('label', 'confirm');
    const checkbox = el('input'); checkbox.type = 'checkbox';
    confirmLabel.append(checkbox, el('span', null,
      'I reviewed the preview above and I want to run this exact change.'));
    modal.append(confirmLabel);
    const actions = el('div', 'actions');
    const cancel = btn('Cancel', 'ghost', closeModal);
    const confirm = btn(res.pkexecAvailable ? 'Confirm and run' : 'Copy terminal command',
      res.danger ? 'danger' : '');
    confirm.disabled = true;
    checkbox.addEventListener('change', () => { confirm.disabled = !checkbox.checked; });
    confirm.addEventListener('click', async () => {
      if (!res.pkexecAvailable) {
        try {
          await navigator.clipboard.writeText('sudo ' + res.terminalCommand);
          toast('Command copied.');
          closeModal();
        } catch { toast('Copy failed; select the command text above manually.'); }
        return;
      }
      confirm.disabled = true; cancel.disabled = true;
      confirm.textContent = 'Re-checking preview, then administrator prompt…';
      modalLocked = true;
      uiBusy++;
      let result;
      try { result = await api.planExecute(res.planId); }
      finally { modalLocked = false; uiBusy--; }
      closeModal();
      if (result.ok) {
        toast('Change completed.');
        state.installed = null;
        render(true);
      } else {
        showMessage('Change did not complete',
          (result.error || 'The command did not succeed.') +
          (result.output ? `\n\nOutput:\n${result.output}` : ''));
        if (result.reason === 'pkexec-missing' && result.terminalCommand)
          toast('Run the shown command in a terminal instead.');
      }
    });
    actions.append(cancel, confirm);
    modal.append(actions);
  });
}
function showMessage(heading, text) {
  openModal(modal => {
    modal.append(el('h2', null, heading));
    const pre = el('pre', 'cmd', text);
    modal.append(pre);
    const actions = el('div', 'actions');
    actions.append(btn('Close', 'ghost', closeModal));
    modal.append(actions);
  });
}

/* ---- package detail ---- */
let detailSeq = 0;
async function showDetail(name) {
  const seq = ++detailSeq;
  const viewAtStart = current;
  const scrollAtStart = content.scrollTop;
  loading(`Loading ${name}…`);
  const res = await api.detail(name);
  if (seq !== detailSeq || current !== viewAtStart) return;
  if (!res.ok || !res.found) {
    toast(res.error || 'Package not found in local data.');
    Promise.resolve(render(false, true)).then(() => { content.scrollTop = scrollAtStart; });
    return;
  }
  const rec = res.record, stanza = res.stanza;
  openModal(modal => {
    modal.append(el('h2', null, name));
    const pills = el('div');
    if (rec && rec.installed) pills.append(pill('installed', 'ok'));
    if (rec && rec.residualConfig) pills.append(pill('residual config', 'warn'));
    if (rec && rec.mark) pills.append(pill(rec.mark, 'gold'));
    if (rec && rec.held) pills.append(pill('held', 'warn'));
    if (rec && rec.protected) pills.append(pill('protected', 'bad'));
    if (!rec) pills.append(pill('not installed', 'dim'));
    modal.append(pills);
    const kv = el('dl', 'kv');
    const rows = [
      ['Installed version', rec ? rec.version : (res.policy.installed || '—')],
      ['Candidate version', res.policy.candidate || stanza.version || '—'],
      ['Architecture', (rec && rec.arch) || stanza.arch || '—'],
      ['Section', (rec && rec.section) || stanza.section || '—'],
      ['Installed size', rec ? formatBytes(rec.sizeBytes)
        : stanza.installedSizeKiB ? formatBytes(stanza.installedSizeKiB * 1024) : '—'],
      ['Download size', stanza.downloadSizeBytes ? formatBytes(stanza.downloadSizeBytes) : '—'],
      ['Maintainer', stanza.maintainer || '—'],
      ['Depends', stanza.depends || '—'],
      ['Recommends', stanza.recommends || '—'],
      ['Installed reverse dependencies', res.reverseDepends.length
        ? res.reverseDepends.join(', ') : 'None found'],
    ];
    for (const [k, v] of rows) { kv.append(el('dt', null, k), el('dd', null, v)); }
    modal.append(kv);
    if (stanza.description) modal.append(el('p', null, stanza.description));
    if (rec && rec.protected)
      modal.append(notice('This package is essential or protected. PackageForge will not remove or purge it.', 'red'));
    const actions = el('div', 'actions');
    actions.append(btn('Close', 'ghost', closeModal));
    if (!rec || !rec.installed) {
      if (!rec || rec.residualConfig)
        actions.append(btn('Install…', '', () => { closeModal(); requestPlan('install', [name]); }));
    } else {
      if (res.policy.candidate && res.policy.candidate !== rec.version)
        actions.append(btn('Upgrade…', '', () => { closeModal(); requestPlan('upgrade-one', [name]); }));
      actions.append(btn(rec.held ? 'Release hold…' : 'Hold…', 'ghost',
        () => { closeModal(); requestPlan(rec.held ? 'unhold' : 'hold', [name]); }));
      actions.append(btn(rec.mark === 'manual' ? 'Mark automatic…' : 'Mark manual…', 'ghost',
        () => { closeModal(); requestPlan(rec.mark === 'manual' ? 'mark-auto' : 'mark-manual', [name]); }));
      if (!rec.protected) {
        actions.append(btn('Remove…', 'danger', () => { closeModal(); requestPlan('remove', [name]); }));
        actions.append(btn('Purge…', 'danger', () => { closeModal(); requestPlan('purge', [name]); }));
      }
    }
    modal.append(actions);
  });
  // Restore the list behind the modal at the same scroll position.
  Promise.resolve(render(false, true)).then(() => { content.scrollTop = scrollAtStart; });
}

/* ---- views ---- */
async function viewOverview(force, keep, token) {
  loading('Reading package state…');
  const res = await api.overview();
  if (current !== 'overview' || (token != null && token !== renderSeq)) return;
  if (!res.ok) { content.replaceChildren(notice(res.error, 'red')); return; }
  const d = res.data, s = d.summary;
  updatesBadge = d.upgradableCount || null;
  buildNav();
  content.replaceChildren();
  if (!d.queryOk) content.append(notice('The package database could not be read fully. Counts may be incomplete.', 'red'));
  if (d.marksOk === false) content.append(notice('Manual/automatic/held marks could not be read fully. Those counts may be incomplete.', 'red'));
  if (d.updatesOk === false) content.append(notice('The upgradable list could not be read fully. The update count may be incomplete.', 'red'));
  if (!d.pkexecAvailable)
    content.append(notice('The system administrator prompt (pkexec) is not available on this system. ' +
      'PackageForge can inspect everything and preview changes, but it will not run changes itself; ' +
      'each preview shows the exact terminal command instead.'));
  if (d.rebootRequired) content.append(notice('A reboot is pending for installed updates.', 'gold'));
  const fresh = listsFreshness(d.lists);
  if (d.lists.listCount === 0 || (d.lists.newestMs && Date.now() - d.lists.newestMs > 2 * 86400000))
    content.append(notice(fresh));
  const grid = el('div', 'grid');
  grid.append(
    card('Installed packages', s.installedCount, `${s.manualCount} manual · ${s.autoCount} automatic`),
    card('Total installed size', formatBytes(s.totalSizeBytes), 'From package metadata; approximate'),
    card('Upgradable', d.upgradableCount, 'In the package lists already on this system'),
    card('Downloaded cache', formatBytes(d.cache.totalBytes), `${d.cache.fileCount} .deb file(s) kept after install`),
    card('Held packages', s.heldCount, 'Kept at their current version'),
    card('Residual configuration', s.residualCount, 'Config left by removed packages'),
    card('System', d.osName, `Kernel ${d.kernel} · ${d.arch} · ${d.hostname}`),
    card('Package lists', d.lists.listCount ? `${d.lists.listCount} file(s)` : 'Empty', fresh),
  );
  content.append(grid);
  const toolbar = el('div', 'toolbar');
  toolbar.append(
    btn('Refresh package lists…', 'ghost', () => requestPlan('update', [])),
    btn('Export package report', 'ghost', async () => {
      const r = await api.exportReport();
      toast(r.ok ? `Report saved to ${r.path}` : r.error);
    }),
    btn('Open A.R.J on GitHub', 'ghost', () => api.openHomepage()),
  );
  content.append(toolbar);
  if (d.oldKernels.length) {
    content.append(el('h2', 'section-title', 'Older installed kernels'));
    content.append(el('p', 'sub',
      `Running kernel: ${d.kernel}. PackageForge lists older kernels for information and never plans kernel removal.`));
    for (const k of d.oldKernels) {
      const row = el('div', 'bar-row');
      row.append(el('span', 'name mono', k.name), el('span', 'sub', k.version),
        el('span', 'size', formatBytes(k.sizeBytes)));
      content.append(row);
    }
  }
  content.append(el('h2', 'section-title', 'Largest installed packages'));
  const max = (d.largest.length && d.largest[0].sizeBytes) || 1;
  for (const p of d.largest) {
    const row = el('div', 'bar-row');
    const meter = el('div', 'meter');
    const fill = el('i'); fill.style.transform = `scaleX(${Math.max(.02, p.sizeBytes / max)})`;
    meter.append(fill);
    const nameBtn = btn(p.name, 'ghost small', () => showDetail(p.name));
    row.append(nameBtn, meter, el('span', 'size', formatBytes(p.sizeBytes)));
    content.append(row);
  }
}

/* Large lists (Installed 150+, Updates 500, Cleanup 300+300, Search 300)
   are built in time-budgeted chunks, one per animation frame, so a view
   switch paints its first screenful immediately instead of blocking on
   every row's DOM, layout and paint in a single frame (measured p95
   frame 33ms+). Rows are created lazily by makeRow, never pre-built.
   table-layout:fixed (style.css) plus the colgroup below keep each
   chunk append from re-laying-out the rows already shown.
   content-visibility on <tr>/row groups was measured and rejected:
   table-internal containment made switches no faster here. A single
   table past ~450 rows also hits a 65ms+ layout/paint longtask on
   this class of CPU, so Updates caps its first render at 300 rows
   with Show more (below), like Installed already did. */
const ROW_CHUNK_MIN = 32; // rows per frame at minimum, even on a slow CPU
const ROW_CHUNK_MAX = 64;
const ROW_CHUNK_BUDGET_MS = 6; // DOM-building budget per frame
const ROW_FIRST_CHUNK = 48; // covers the first screenful plus overscroll
function packageTable(items, makeRow, options = {}) {
  const wrap = el('div', 'table-wrap');
  const table = el('table');
  table.setAttribute('aria-rowcount', String(items.length + 1));
  const headers = options.headers || ['Package', 'Version', 'Size', 'State', ''];
  if (options.widths) {
    const colgroup = el('colgroup');
    for (const width of options.widths) {
      const col = el('col');
      if (width) col.style.width = width;
      colgroup.append(col);
    }
    table.append(colgroup);
  }
  const head = el('tr');
  for (const h of headers) head.append(el('th', null, h));
  const thead = el('thead'); thead.append(head); table.append(thead);
  const tbody = el('tbody');
  table.append(tbody);
  wrap.append(table);
  let index = 0;
  const firstChunk = Math.min(items.length,
    Math.max(ROW_FIRST_CHUNK, options.initialRows || 0));
  if (items.length > firstChunk) {
    // Reserve the approximate final height so the scrollbar and the
    // content below the table do not jump as chunks arrive, and a
    // restored scroll position stays valid before its rows exist.
    wrap.style.minHeight = `${44 + items.length * 60}px`;
  }
  const addChunk = () => {
    const start = performance.now();
    const limit = index === 0 ? firstChunk : ROW_CHUNK_MAX;
    const frag = document.createDocumentFragment();
    let added = 0;
    while (index < items.length && added < limit) {
      const tr = makeRow(items[index]);
      tr.setAttribute('aria-rowindex', String(index + 2));
      frag.append(tr);
      index++; added++;
      if (index > firstChunk && added >= ROW_CHUNK_MIN && added % 16 === 0 &&
          performance.now() - start > ROW_CHUNK_BUDGET_MS) break;
    }
    tbody.append(frag);
    if (index < items.length) {
      // A view switch or re-render detaches this table; its remaining
      // chunks must not keep building rows nobody will see.
      requestAnimationFrame(() => { if (table.isConnected) addChunk(); });
    } else if (wrap.style.minHeight) {
      wrap.style.minHeight = '';
    }
  };
  addChunk();
  return wrap;
}
function statePills(p) {
  const cell = el('td');
  if (p.installed) cell.append(pill('installed', 'ok'));
  if (p.residualConfig) cell.append(pill('residual', 'warn'));
  if (p.mark) cell.append(pill(p.mark, p.mark === 'manual' ? 'gold' : 'dim'));
  if (p.held) cell.append(pill('held', 'warn'));
  if (p.protected) cell.append(pill('protected', 'bad'));
  return cell;
}

async function viewInstalled(force, keepScroll, token) {
  if (token == null) token = ++renderSeq;
  const scrollBefore = keepScroll ? content.scrollTop : 0;
  if (!state.installed || force) {
    loading('Reading installed packages…');
    const res = await api.installed(force);
    if (current !== 'installed' || token !== renderSeq) return;
    if (!res.ok) { content.replaceChildren(notice(res.error, 'red')); return; }
    state.installed = res.packages;
  }
  const f = state.filter;
  const query = f.query.trim().toLowerCase();
  let rows = state.installed.filter(p => {
    if (f.mark === 'manual' && p.mark !== 'manual') return false;
    if (f.mark === 'auto' && p.mark !== 'auto') return false;
    if (f.mark === 'held' && !p.held) return false;
    if (f.mark === 'residual' && !p.residualConfig) return false;
    if (f.mark === 'installed' && !p.installed) return false;
    if (!query) return true;
    return p.name.toLowerCase().includes(query) ||
      (p.summary || '').toLowerCase().includes(query) ||
      (p.section || '').toLowerCase().includes(query);
  });
  rows.sort((a, b) => f.sort === 'size-desc' ? b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name)
    : f.sort === 'size-asc' ? a.sizeBytes - b.sizeBytes || a.name.localeCompare(b.name)
    : f.sort === 'section' ? (a.section || '').localeCompare(b.section || '') || a.name.localeCompare(b.name)
    : a.name.localeCompare(b.name));
  const totalBytes = rows.reduce((a, p) => a + p.sizeBytes, 0);
  content.replaceChildren();
  const toolbar = el('div', 'toolbar');
  const searchInput = el('input'); searchInput.type = 'search';
  searchInput.placeholder = 'Filter by name, description, section';
  searchInput.value = f.query; searchInput.setAttribute('aria-label', 'Filter packages');
  let debounce = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(debounce);
      debounce = setTimeout(() => {
      f.query = searchInput.value; f.shown = 150; pendingFocus = 'filter';
      viewInstalled(false, true);
    }, 160);
  });
  const markSelect = el('select'); markSelect.setAttribute('aria-label', 'Filter by state');
  for (const [value, label] of [['all', 'All states'], ['installed', 'Installed'], ['manual', 'Manual'],
      ['auto', 'Automatic'], ['held', 'Held'], ['residual', 'Residual config']]) {
    const opt = el('option', null, label); opt.value = value;
    if (f.mark === value) opt.selected = true;
    markSelect.append(opt);
  }
  markSelect.addEventListener('change', () => { f.mark = markSelect.value; f.shown = 150; pendingFocus = 'mark'; viewInstalled(false, true); });
  const sortSelect = el('select'); sortSelect.setAttribute('aria-label', 'Sort packages');
  for (const [value, label] of [['size-desc', 'Largest first'], ['size-asc', 'Smallest first'],
      ['name', 'Name'], ['section', 'Section']]) {
    const opt = el('option', null, label); opt.value = value;
    if (f.sort === value) opt.selected = true;
    sortSelect.append(opt);
  }
  sortSelect.addEventListener('change', () => { f.sort = sortSelect.value; pendingFocus = 'sort'; viewInstalled(false, true); });
  toolbar.append(searchInput, markSelect, sortSelect,
    el('span', 'sub', `${rows.length} package(s) · ${formatBytes(totalBytes)}`));
  content.append(toolbar);
  const restoreFocus = () => {
    if (!pendingFocus) return;
    const target = pendingFocus === 'filter' ? searchInput
      : pendingFocus === 'mark' ? markSelect : sortSelect;
    pendingFocus = null;
    target.focus();
    if (target === searchInput) {
      const end = target.value.length;
      try { target.setSelectionRange(end, end); } catch {}
    }
  };
  if (!rows.length) {
    content.append(el('div', 'empty', 'No packages match this filter.'));
    restoreFocus();
    return;
  }
  const shown = rows.slice(0, f.shown);
  content.append(packageTable(shown, p => {
    const tr = el('tr');
    const nameCell = el('td');
    nameCell.append(el('div', 'mono', p.name), el('div', 'sub', p.summary || p.section || ''));
    const actionCell = el('td');
    const actions = el('div', 'row-actions');
    actions.append(btn('Details', 'ghost small', () => showDetail(p.name)));
    actionCell.append(actions);
    tr.append(nameCell, el('td', 'mono', p.version), el('td', null, formatBytes(p.sizeBytes)),
      statePills(p), actionCell);
    return tr;
  }, { widths: [null, '22%', '11%', '18%', '96px'],
    // Restoring a deep scroll position (detail return, Show more) needs
    // the rows above it present in the first chunk, as before chunking.
    initialRows: keepScroll
      ? Math.ceil((scrollBefore + content.clientHeight) / 60) + 8 : 0 }));
  if (rows.length > shown.length) {
    const more = el('div', 'toolbar');
    more.append(btn(`Show more (${rows.length - shown.length} remaining)`, 'ghost',
      () => { f.shown += 300; viewInstalled(false, true); }));
    content.append(more);
  }
  if (keepScroll) content.scrollTop = scrollBefore;
  // The toolbar is rebuilt on every filter change; without this the
  // filter input loses focus while the user is still typing.
  restoreFocus();
}

async function viewSearch() {
  content.replaceChildren();
  const toolbar = el('div', 'toolbar');
  const input = el('input'); input.type = 'search';
  input.placeholder = 'Search available packages, e.g. editor';
  input.value = state.searchQuery; input.setAttribute('aria-label', 'Search available packages');
  const runSearch = async () => {
    state.searchQuery = input.value;
    state.searchError = '';
    const seq = ++renderSeq;
    loading('Searching local package lists…');
    const res = await api.search(input.value);
    if (current !== 'search' || seq !== renderSeq) return;
    if (!res.ok) { state.searchRows = null; state.searchError = res.error; viewSearch(); return; }
    state.searchRows = res;
    viewSearch();
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') runSearch(); });
  toolbar.append(input, btn('Search', '', runSearch),
    btn('Refresh package lists…', 'ghost', () => requestPlan('update', [])));
  content.append(toolbar);
  if (state.searchError) content.append(notice(state.searchError, 'red'));
  if (!state.searchRows) {
    if (!state.searchError)
      content.append(el('div', 'empty',
        'Search uses the package lists already on this system. If results are empty or old, refresh the lists first.'));
    return;
  }
  const res = state.searchRows;
  content.append(notice(listsFreshness(res.lists), 'gold'));
  if (!res.rows.length) {
    content.append(el('div', 'empty', 'No packages match. Try a shorter term, or refresh the package lists.'));
    return;
  }
  content.append(el('p', 'sub', `${res.rows.length} result(s)${res.truncated ? ' (truncated)' : ''}`));
  content.append(packageTable(res.rows, p => {
    const tr = el('tr');
    const nameCell = el('td');
    nameCell.append(el('div', 'mono', p.name), el('div', 'sub', p.summary || ''));
    const stateCell = el('td');
    stateCell.append(p.installed ? pill(`installed ${p.installedVersion}`, 'ok') : pill('not installed', 'dim'));
    const actionCell = el('td');
    const actions = el('div', 'row-actions');
    actions.append(btn('Details', 'ghost small', () => showDetail(p.name)));
    if (!p.installed)
      actions.append(btn('Install…', 'small', () => requestPlan('install', [p.name])));
    actionCell.append(actions);
    tr.append(nameCell, el('td', null, p.sizeBytes ? formatBytes(p.sizeBytes) : '—'), stateCell, actionCell);
    return tr;
  }, { headers: ['Package', 'Installed size', 'State', ''],
    widths: [null, '16%', '20%', '176px'] }));
}
async function viewUpdates(force, keep, token, reuse = false) {
  const scrollBefore = keep ? content.scrollTop : 0;
  let d;
  if (reuse && state.updatesData) {
    d = state.updatesData; // Show more must not re-query apt
  } else {
    loading('Checking local lists for updates…');
    const res = await api.updates();
    if (current !== 'updates' || (token != null && token !== renderSeq)) return;
    if (!res.ok) { content.replaceChildren(notice(res.error, 'red')); return; }
    d = res.data;
    state.updatesData = d;
  }
  updatesBadge = d.updates.length || null;
  buildNav();
  content.replaceChildren();
  content.append(notice(listsFreshness(d.lists), 'gold'));
  const toolbar = el('div', 'toolbar');
  toolbar.append(btn('Refresh package lists…', 'ghost', () => requestPlan('update', [])));
  if (d.updates.length)
    toolbar.append(btn(`Upgrade all (${d.updates.length})…`, '', () => requestPlan('upgrade', [])));
  content.append(toolbar);
  const simLine = el('p', 'sub', 'Upgrade simulation running in the background…');
  content.append(simLine);
  api.upgradeSimulation().then(res => {
    if (current !== 'updates' || !simLine.isConnected) return;
    if (res.ok && res.data.simulation && res.data.simulation.summary) {
      const s = res.data.simulation.summary;
      simLine.textContent =
        `Upgrade simulation: ${s.upgraded} upgraded, ${s.newlyInstalled} newly installed, ` +
        `${s.toRemove} to remove, ${s.notUpgraded} not upgraded.`;
    } else {
      simLine.textContent = `Simulation note: ${(res.data && res.data.simulationError) || res.error || 'unavailable'}`;
    }
  }).catch(() => { if (simLine.isConnected) simLine.textContent = 'Upgrade simulation unavailable.'; });
  if (!d.updates.length) {
    content.append(el('div', 'empty',
      'No upgradable packages in the local lists. Refresh the lists to check for newer information.'));
    return;
  }
  const shownUpdates = d.updates.slice(0, state.updatesShown);
  if (d.updates.length > shownUpdates.length)
    content.append(el('p', 'sub', `Showing the first ${shownUpdates.length} of ${d.updates.length} upgradable packages. Upgrade all still covers every one.`));
  content.append(packageTable(shownUpdates, p => {
    const tr = el('tr');
    const nameCell = el('td');
    nameCell.append(el('div', 'mono', p.name), el('div', 'sub', p.suite));
    const actionCell = el('td');
    const actions = el('div', 'row-actions');
    actions.append(btn('Details', 'ghost small', () => showDetail(p.name)),
      btn('Upgrade…', 'small', () => requestPlan('upgrade-one', [p.name])));
    actionCell.append(actions);
    tr.append(nameCell, el('td', 'mono', p.fromVersion), el('td', 'mono', p.version), actionCell);
    return tr;
  }, { headers: ['Package', 'Installed', 'Candidate', ''],
    widths: [null, '24%', '24%', '176px'] }));
  if (d.updates.length > shownUpdates.length) {
    const more = el('div', 'toolbar');
    more.append(btn(`Show more (${d.updates.length - shownUpdates.length} remaining)`, 'ghost',
      () => { state.updatesShown += 300; viewUpdates(false, true, null, true); }));
    content.append(more);
  }
  if (keep) content.scrollTop = scrollBefore;
}

async function viewCleanup(force, keep, token) {
  loading('Analyzing orphans, residual configuration, and cache. The orphan simulation can take a while on a loaded system…');
  const res = await api.cleanup(force);
  if (current !== 'cleanup' || (token != null && token !== renderSeq)) return;
  if (!res.ok) { content.replaceChildren(notice(res.error, 'red')); return; }
  const d = res.data;
  content.replaceChildren();
  content.append(el('p', 'sub',
    'Analysis only until you confirm a plan. Orphans come from simulating the system orphan cleanup, ' +
    'so this list is exactly what the system tools propose.'));

  content.append(el('h2', 'section-title',
    `Orphaned automatic packages (${d.orphans.length}, ${formatBytes(d.orphanBytes)})`));
  if (d.simulationError) content.append(notice(`Simulation note: ${d.simulationError}`));
  if (!d.orphans.length) content.append(el('div', 'empty', 'No orphaned automatic packages found.'));
  else {
    if (d.orphans.length > 300)
      content.append(el('p', 'sub', `Showing the first 300 of ${d.orphans.length} orphaned packages. The removal plan still covers every one.`));
    content.append(packageTable(d.orphans.slice(0, 300), p => {
      const tr = el('tr');
      const nameCell = el('td');
      nameCell.append(el('div', 'mono', p.name), el('div', 'sub', p.summary || ''));
      const actionCell = el('td');
      const actions = el('div', 'row-actions');
      actions.append(btn('Details', 'ghost small', () => showDetail(p.name)),
        btn('Mark manual…', 'ghost small', () => requestPlan('mark-manual', [p.name])));
      actionCell.append(actions);
      tr.append(nameCell, el('td', 'mono', p.version), el('td', null, formatBytes(p.sizeBytes)), actionCell);
      return tr;
    }, { headers: ['Package', 'Version', 'Size', ''],
      widths: [null, '24%', '12%', '216px'] }));
    const toolbar = el('div', 'toolbar');
    toolbar.append(
      btn('Remove orphans…', 'danger', () => requestPlan('autoremove', [])),
      btn('Remove orphans with configuration…', 'danger', () => requestPlan('autoremove-purge', [])));
    content.append(toolbar);
    content.append(el('p', 'sub',
      'If you use one of these directly, mark it manual instead of removing it.'));
  }

  content.append(el('h2', 'section-title', `Residual configuration (${d.residual.length})`));
  if (!d.residual.length) content.append(el('div', 'empty', 'No residual configuration found.'));
  else {
    if (d.residual.length > 300)
      content.append(el('p', 'sub', `Showing the first 300 of ${d.residual.length} residual entries.`));
    content.append(packageTable(d.residual.slice(0, 300), p => {
      const tr = el('tr');
      const nameCell = el('td');
      nameCell.append(el('div', 'mono', p.name), el('div', 'sub', p.summary || ''));
      tr.append(nameCell, el('td', 'mono', p.version), el('td', null, formatBytes(p.sizeBytes)));
      return tr;
    }, { headers: ['Package', 'Last version', 'Size'],
      widths: [null, '30%', '14%'] }));
    const toolbar = el('div', 'toolbar');
    if (d.residual.length > 2000)
      content.append(el('p', 'sub',
        `One plan purges at most 2000 entries; this plan covers the first 2000 of ${d.residual.length}. Run cleanup again afterwards for the rest.`));
    toolbar.append(btn('Purge residual configuration…', 'danger',
      () => requestPlan('residual-purge', d.residual.slice(0, 2000).map(p => p.name))));
    content.append(toolbar);
  }

  content.append(el('h2', 'section-title',
    `Downloaded package cache (${d.cache.fileCount} file(s), ${formatBytes(d.cache.totalBytes)})`));
  content.append(el('p', 'sub',
    'Downloaded .deb files kept after installation. Clearing them does not affect installed packages.'));
  if (d.cache.files.length) {
    const max = d.cache.files[0].bytes || 1;
    for (const f of d.cache.files.slice(0, 12)) {
      const row = el('div', 'bar-row');
      const meter = el('div', 'meter');
      const fill = el('i'); fill.style.transform = `scaleX(${Math.max(.02, f.bytes / max)})`;
      meter.append(fill);
      row.append(el('span', 'name mono', f.name), meter, el('span', 'size', formatBytes(f.bytes)));
      content.append(row);
    }
    if (d.cache.files.length > 12)
      content.append(el('p', 'sub', `…and ${d.cache.files.length - 12} more file(s) shown in the plan preview count.`));
  }
  const cacheToolbar = el('div', 'toolbar');
  cacheToolbar.append(
    btn('Clear obsolete cached files…', 'ghost', () => requestPlan('cache-autoclean', [])),
    btn('Clear whole cache…', 'danger', () => requestPlan('cache-clean', [])));
  content.append(cacheToolbar);

  if (d.oldKernels.length) {
    content.append(el('h2', 'section-title', 'Older installed kernels (information only)'));
    content.append(el('p', 'sub',
      `Running kernel: ${d.runningKernel}. Keep at least the running kernel and one fallback. ` +
      'PackageForge never plans kernel removal.'));
    for (const k of d.oldKernels) {
      const row = el('div', 'bar-row');
      row.append(el('span', 'name mono', k.name), el('span', 'sub', k.version),
        el('span', 'size', formatBytes(k.sizeBytes)));
      content.append(row);
    }
  }
}

async function viewHistory(force, keep, token) {
  loading('Reading package history…');
  const res = await api.history();
  if (current !== 'history' || (token != null && token !== renderSeq)) return;
  content.replaceChildren();
  if (!res.ok || !res.entries.length) {
    content.append(el('div', 'empty', 'No package history is readable on this system.'));
    return;
  }
  for (const entry of res.entries) {
    const c = el('div', 'card');
    c.style.marginBottom = '14px';
    c.append(el('h3', null, entry.startDate));
    for (const change of entry.changes) {
      c.append(el('p', null,
        `${change.kind}: ${change.packages.map(p => p.name).join(', ')}`));
    }
    content.append(c);
  }
}

function viewGuide() {
  content.replaceChildren();
  const wrap = el('div', 'guide');
  wrap.append(el('p', null,
    'The same guide is published as GUIDE.md with the application. PackageForge by A.R.J.'));
  for (const section of window.PACKAGEFORGE_GUIDE || []) {
    wrap.append(el('h3', null, section.title));
    for (const block of section.blocks) {
      if (block.p) wrap.append(el('p', null, block.p));
      if (block.list) {
        const ul = el('ul');
        for (const item of block.list) ul.append(el('li', null, item));
        wrap.append(ul);
      }
    }
  }
  content.append(wrap);
}

function viewPro() {
  content.replaceChildren();
  const grid = el('div', 'grid');
  const free = el('div', 'card');
  free.append(el('h3', null, 'Free'), el('div', 'big', 'Complete'),
    el('p', null, 'Package inspection, updates information, search, sizes, orphan and cache ' +
      'analysis, and preview-first confirmed changes are free and not blocked.'));
  const pro = el('div', 'card');
  pro.append(el('h3', null, 'Pro (planned)'), el('div', 'big', 'Not active'),
    el('p', null, 'The architecture reserves feature entitlements and license-key activation ' +
      'for a future Pro path. No payment, checkout, wallet, or activation exists in this ' +
      'release, and nothing asks for payment.'));
  const sponsor = el('div', 'card');
  sponsor.append(el('h3', null, 'Sponsor (planned)'), el('div', 'big', 'Not active'),
    el('p', null, 'Sponsor details will be published by A.R.J when they exist. This build ' +
      'contains no wallet address and no donation or payment link.'));
  grid.append(free, pro, sponsor);
  content.append(grid);
  const toolbar = el('div', 'toolbar');
  toolbar.append(btn('Open A.R.J on GitHub', 'ghost', () => api.openHomepage()));
  content.append(toolbar);
}

function render(force = false, keep = false) {
  const views = { overview: viewOverview, installed: viewInstalled, search: viewSearch,
    updates: viewUpdates, cleanup: viewCleanup, history: viewHistory,
    guide: viewGuide, pro: viewPro };
  const token = ++renderSeq;
  return Promise.resolve(views[current](force, keep, token)).catch(e => {
    if (token === renderSeq)
      content.replaceChildren(notice(`Unexpected error: ${String(e && e.message || e)}`, 'red'));
  });
}

setDrawer(drawerOpen);
buildNav();
render();

/* ---------- Back law (2026-12-17) ----------
   Internal Back/navigation is immediate unless unsaved changes or a running
   operation would be lost; then a clear Keep/Discard (or Stay/Cancel)
   choice is shown. The renderer also reports dirty/running state to the
   main process, which asks Stay / Exit before the window closes. */
function backLawConfirm({ title, body, keepLabel = 'Keep editing', discardLabel = 'Discard' }) {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', title);
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;' +
      'align-items:center;justify-content:center;padding:18px;box-sizing:border-box;' +
      'background:rgba(0,0,0,.72)';
    const card = document.createElement('div');
    card.style.cssText = 'box-sizing:border-box;width:min(440px,92vw);max-height:88vh;overflow:auto;' +
      'background:linear-gradient(160deg,#1c1a17,#0a0a0c 55%);color:#f5efe2;' +
      'border:1px solid #e8b33c;border-radius:16px;padding:22px;' +
      'box-shadow:0 18px 50px rgba(0,0,0,.65),inset 0 1px 0 rgba(255,255,255,.14);' +
      'font:15px/1.5 system-ui,sans-serif';
    const h = document.createElement('h2');
    h.textContent = title;
    h.style.cssText = 'margin:0 0 10px;font-size:19px;color:#ffd977;overflow-wrap:anywhere';
    const p = document.createElement('p');
    p.textContent = body;
    p.style.cssText = 'margin:0 0 18px;color:#e8e0cd;overflow-wrap:anywhere';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap';
    const keep = document.createElement('button');
    keep.type = 'button'; keep.textContent = keepLabel;
    keep.style.cssText = 'min-height:44px;padding:10px 18px;border-radius:10px;cursor:pointer;' +
      'background:transparent;color:#ffd977;border:1px solid #e8b33c;font:inherit;font-weight:600';
    const discard = document.createElement('button');
    discard.type = 'button'; discard.textContent = discardLabel;
    discard.style.cssText = 'min-height:44px;padding:10px 18px;border-radius:10px;cursor:pointer;' +
      'background:linear-gradient(160deg,#ff4d55,#b3001b);color:#fff;border:1px solid #ff8a90;' +
      'font:inherit;font-weight:700;box-shadow:inset 0 1px 0 rgba(255,255,255,.35)';
    const done = value => {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      resolve(value);
    };
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
    };
    document.addEventListener('keydown', onKey, true);
    keep.addEventListener('click', () => done(false));
    discard.addEventListener('click', () => done(true));
    overlay.addEventListener('click', e => { if (e.target === overlay) done(false); });
    row.append(keep, discard);
    card.append(h, p, row);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    keep.focus();
  });
}
let __backLawLastState = '';
function backLawReport(bridge, dirty, running, detail) {
  const state = { dirty: !!dirty, running: !!running, detail: detail || '' };
  const key = JSON.stringify(state);
  if (key === __backLawLastState) return;
  __backLawLastState = key;
  try {
    if (bridge && typeof bridge.reportExitState === 'function') bridge.reportExitState(state);
  } catch { /* main process also tracks running work itself */ }
}
function backLawWatch(bridge, check) {
  const tick = () => {
    try {
      const r = check() || {};
      backLawReport(bridge, r.dirty, r.running, r.detail);
    } catch { /* a transient DOM state must never break the app */ }
  };
  tick();
  setInterval(tick, 600);
}

backLawWatch(window.packageForge, () => ({
  running: uiBusy > 0,
  detail: uiBusy > 0
    ? 'A package preview or operation is in progress. Exiting now stops it; a change already running through the administrator prompt can leave packages needing repair.'
    : '',
}));
