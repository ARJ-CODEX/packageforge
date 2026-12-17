'use strict';
/* PackageForge main process by A.R.J (FORGE brand).
   Safety model:
   - The renderer is sandboxed, context-isolated, and has no Node access.
   - It can only call named IPC operations; it can never supply a command,
     a path, or shell text. Package names are validated in core.js.
   - Every change is a plan: exact argv preview, simulation where the system
     tools support it, explicit confirmation in the interface, then execution
     through the system administrator prompt (pkexec). If pkexec is missing,
     the plan fails closed and the exact terminal command is shown instead.
     PackageForge never runs a silent privileged command.
   - Child processes are tracked and killed on quit; plans expire in
     five minutes and can be executed at most once. */
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { installBackLaw, killChildrenAndWait, waitUntil } = require('./back-law');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { runChild, killChildTree } = require('./run-child');
const core = require('./core');

const CACHE_DIR = '/var/cache/apt/archives';
const LISTS_DIR = '/var/lib/apt/lists';
const STATUS_FILE = '/var/lib/dpkg/status';
const HISTORY_FILE = '/var/log/apt/history.log';
const PLAN_TTL_MS = 5 * 60 * 1000;
const children = new Set();
const plans = new Map();
let win = null;
let installedCache = null; // {at, data}

function scannerPath() {
  const packaged = process.resourcesPath && path.join(process.resourcesPath, 'packageforge-scan');
  if (packaged && fs.existsSync(packaged)) return packaged;
  const local = path.join(__dirname, 'bin', 'packageforge-scan');
  return fs.existsSync(local) ? local : null;
}
function pkexecPath() {
  for (const p of ['/usr/bin/pkexec', '/bin/pkexec']) if (fs.existsSync(p)) return p;
  return null;
}

function run(cmd, args, timeoutMs = 30000, maxOut = 8_000_000) {
  // Process-group runner: apt/pkexec grandchildren cannot hold the pipes
  // open past exit/timeout or survive quit as orphans (run-child.js).
  return runChild(cmd, args, { timeoutMs, children, maxOut, maxErr: 200_000,
    env: { ...process.env, LC_ALL: 'C', LANG: 'C' } });
}

async function readText(p) { try { return await fsp.readFile(p, 'utf8'); } catch { return ''; } }

/* ---- data collection (all read-only) ---- */
async function collectInstalled(force = false) {
  if (!force && installedCache && Date.now() - installedCache.at < 30_000) return installedCache.data;
  const fmt = '${Package}\t${Version}\t${Architecture}\t${Installed-Size}\t${db:Status-Abbrev}\t${Section}\t${Priority}\t${Essential}\t${binary:Summary}\n';
  const [query, manual, auto, held] = await Promise.all([
    run('dpkg-query', ['-W', `-f=${fmt}`], 60000),
    run('apt-mark', ['showmanual'], 30000),
    run('apt-mark', ['showauto'], 30000),
    run('apt-mark', ['showhold'], 30000),
  ]);
  const packages = core.parseDpkgQuery(query.out);
  const manualSet = core.parseNameList(manual.out);
  const autoSet = core.parseNameList(auto.out);
  const heldSet = core.parseNameList(held.out);
  for (const p of packages) {
    p.mark = manualSet.has(p.name) ? 'manual' : autoSet.has(p.name) ? 'auto' : '';
    p.held = heldSet.has(p.name);
    p.protected = core.isProtected(p);
  }
  const data = { packages, manualSet, autoSet, heldSet,
    summary: core.summarize(packages, manualSet, autoSet, heldSet),
    queryOk: query.code === 0 };
  installedCache = { at: Date.now(), data };
  return data;
}

async function cacheScan() {
  const bin = scannerPath();
  if (bin) {
    const r = await run(bin, ['cache', CACHE_DIR], 60000);
    if (r.code === 0) {
      const files = [];
      let total = null;
      for (const line of r.out.split('\n')) {
        if (!line.trim()) continue;
        try {
          const row = JSON.parse(line);
          if (row.total) total = row;
          else if (typeof row.name === 'string' && Number.isFinite(row.bytes)) files.push(row);
        } catch {}
      }
      if (total) return { files: files.slice(0, 1000), totalBytes: total.bytes,
        fileCount: total.files, engine: 'rust' };
    }
  }
  // Node fallback: asynchronous, symlinks never followed.
  try {
    const names = await fsp.readdir(CACHE_DIR);
    const files = [];
    await Promise.all(names.filter(n => n.endsWith('.deb')).map(async name => {
      try {
        const m = await fsp.lstat(path.join(CACHE_DIR, name));
        if (m.isFile() && !m.isSymbolicLink())
          files.push({ name, bytes: m.size, mtimeMs: Math.round(m.mtimeMs) });
      } catch {}
    }));
    files.sort((a, b) => b.bytes - a.bytes);
    return { files: files.slice(0, 1000),
      totalBytes: files.reduce((a, f) => a + f.bytes, 0),
      fileCount: files.length, engine: 'node-fallback' };
  } catch {
    return { files: [], totalBytes: 0, fileCount: 0, engine: 'unavailable' };
  }
}

async function statusSummary() {
  const bin = scannerPath();
  if (bin) {
    const r = await run(bin, ['status', STATUS_FILE], 30000);
    if (r.code === 0) {
      try {
        const row = JSON.parse(r.out.trim());
        if (Number.isFinite(row.installed)) return { ...row, engine: 'rust' };
      } catch {}
    }
  }
  const text = await readText(STATUS_FILE);
  let installed = 0, residual = 0, totalKiB = 0, si = false, sr = false, sk = 0;
  const flush = () => { if (si) { installed++; totalKiB += sk; } else if (sr) residual++; si = sr = false; sk = 0; };
  for (const line of text.split('\n')) {
    if (!line) flush();
    else if (line.startsWith('Status: ')) {
      si = line === 'Status: install ok installed';
      sr = line === 'Status: deinstall ok config-files';
    } else if (line.startsWith('Installed-Size: ')) sk = Number(line.slice(16)) || 0;
  }
  flush();
  return { installed, residual, totalKiB, engine: 'node-fallback' };
}

async function listsState() {
  try {
    const names = await fsp.readdir(LISTS_DIR);
    const lists = names.filter(n => n.endsWith('_Packages') || n.endsWith('_Release') || n.endsWith('_InRelease'));
    let newest = 0;
    for (const name of lists.slice(0, 200)) {
      try { newest = Math.max(newest, (await fsp.stat(path.join(LISTS_DIR, name))).mtimeMs); } catch {}
    }
    return { listCount: lists.length, newestMs: newest || null };
  } catch { return { listCount: 0, newestMs: null }; }
}

async function overview() {
  const [installed, cache, lists, upgradable, status] = await Promise.all([
    collectInstalled(),
    cacheScan(),
    listsState(),
    run('apt', ['list', '--upgradable'], 60000),
    statusSummary(),
  ]);
  const updates = core.parseUpgradable(upgradable.out);
  const osRelease = await readText('/etc/os-release');
  const pretty = (osRelease.match(/^PRETTY_NAME="?([^"\n]+)/m) || [])[1] || 'Linux';
  let rebootRequired = false;
  try { await fsp.access('/var/run/reboot-required'); rebootRequired = true; } catch {}
  const largest = core.sortPackages(installed.packages.filter(p => p.installed), 'size-desc').slice(0, 8);
  return {
    osName: pretty, kernel: os.release(), arch: os.arch(), hostname: os.hostname(),
    summary: installed.summary, statusEngine: status.engine, cacheEngine: cache.engine,
    cache: { totalBytes: cache.totalBytes, fileCount: cache.fileCount },
    lists, upgradableCount: updates.length, rebootRequired,
    oldKernels: core.oldKernels(installed.packages, os.release()),
    largest, pkexecAvailable: Boolean(pkexecPath()),
    queryOk: installed.queryOk,
  };
}

async function updates() {
  // The list is comparatively fast; the upgrade simulation can take tens of
  // seconds on a loaded system, so it is fetched separately and never
  // blocks the list.
  const list = await run('apt', ['list', '--upgradable'], 60000);
  return { updates: core.parseUpgradable(list.out), lists: await listsState() };
}
let upgradeSimCache = null;
async function upgradeSimulation() {
  if (upgradeSimCache && Date.now() - upgradeSimCache.at < 60_000) return upgradeSimCache.data;
  const sim = await run('apt-get', ['--simulate', 'upgrade'], 180000);
  const data = { simulation: core.parseSimulation(sim.out),
    simulationError: sim.code === 0 ? '' : (sim.err || sim.out).trim().slice(-600) };
  upgradeSimCache = { at: Date.now(), data };
  return data;
}

let cleanupCache = null;
async function cleanupAnalysis(force = false) {
  if (!force && cleanupCache && Date.now() - cleanupCache.at < 60_000) return cleanupCache.data;
  const [installed, cache, autoSim] = await Promise.all([
    collectInstalled(),
    cacheScan(),
    run('apt-get', ['--simulate', 'autoremove'], 90000),
  ]);
  const byName = new Map(installed.packages.map(p => [p.name, p]));
  const sim = core.parseSimulation(autoSim.out);
  const orphans = sim.remove.map(r => {
    const rec = byName.get(r.name);
    return { name: r.name, version: r.fromVersion || (rec && rec.version) || '',
      sizeBytes: rec ? rec.sizeBytes : 0, summary: rec ? rec.summary : '' };
  });
  const data = {
    orphans, orphanBytes: orphans.reduce((a, o) => a + o.sizeBytes, 0),
    simulationError: autoSim.code === 0 ? '' : (autoSim.err || autoSim.out).trim().slice(-600),
    residual: installed.packages.filter(p => p.residualConfig),
    cache, oldKernels: core.oldKernels(installed.packages, os.release()),
    runningKernel: os.release(),
  };
  cleanupCache = { at: Date.now(), data };
  return data;
}

async function search(query) {
  if (!core.validateSearchQuery(query)) return { ok: false, error: 'Enter 2 to 80 characters: letters, digits, spaces, plus, hyphen, period, or underscore.' };
  const installed = await collectInstalled();
  const byName = new Map(installed.packages.map(p => [p.name, p]));
  const r = await run('apt-cache', ['search', '--', query.trim()], 60000);
  const parsed = core.parseSearchResults(r.out, 301);
  const rows = parsed.slice(0, 300).map(row => {
    const rec = byName.get(row.name);
    return { ...row, installed: Boolean(rec && rec.installed),
      installedVersion: rec ? rec.version : '', sizeBytes: rec ? rec.sizeBytes : 0 };
  });
  return { ok: true, rows, truncated: r.truncated || parsed.length > 300, lists: await listsState() };
}

async function detail(name) {
  if (!core.validatePackageName(name)) return { ok: false, error: 'Invalid package name.' };
  const installed = await collectInstalled();
  const rec = installed.packages.find(p => p.name === name) ||
    installed.packages.find(p => p.name === core.baseName(name));
  const [show, policy, rdepends] = await Promise.all([
    run('apt-cache', ['show', '--', name], 30000),
    run('apt-cache', ['policy', '--', name], 30000),
    run('apt-cache', ['rdepends', '--installed', '--', name], 30000),
  ]);
  const stanza = core.parseShowStanza(show.out);
  const reverse = [...new Set(rdepends.out.split('\n').slice(2)
    .map(l => l.trim().replace(/^\|\s*/, ''))
    .filter(n => core.validatePackageName(n)))].slice(0, 100);
  return { ok: true, record: rec || null, stanza,
    policy: core.parsePolicy(policy.out), reverseDepends: reverse,
    found: Boolean(rec) || Boolean(stanza.name) };
}

/* ---- plans ---- */
async function createPlan(action, packages) {
  const installed = await collectInstalled();
  const byName = new Map(installed.packages.map(p => [p.name, p]));
  const plan = core.validatePlanRequest(action, packages, byName);
  if (!plan.ok) return plan;
  let simulation = null, simulationError = '';
  const simArgv = core.simulationArgv(plan);
  if (simArgv) {
    const r = await run(simArgv[0], simArgv.slice(1), 120000);
    simulation = core.parseSimulation(r.out);
    if (r.code !== 0) {
      simulationError = (r.err || r.out).trim().slice(-800) ||
        'The system tools could not simulate this change.';
      return { ok: false, error: `Simulation failed, so no plan was created. ${simulationError}` };
    }
    if (core.simulationBlocksPlan(plan, simulation, byName)) {
      return { ok: false, error: 'Simulation shows this change would remove an essential or protected package. PackageForge refuses to create this plan.' };
    }
    const nothing = simulation.summary &&
      simulation.summary.upgraded + simulation.summary.newlyInstalled + simulation.summary.toRemove === 0;
    if (nothing) return { ok: false, error: 'Simulation shows nothing would change, so no plan was created.' };
  }
  let cacheInfo = null;
  if (action === 'cache-clean' || action === 'cache-autoclean') {
    cacheInfo = await cacheScan();
    if (action === 'cache-clean' && cacheInfo.fileCount === 0)
      return { ok: false, error: 'The downloaded package cache is already empty.' };
  }
  const id = crypto.randomUUID();
  const record = { id, plan, simulation, cacheInfo, createdAt: Date.now(),
    expiresAt: Date.now() + PLAN_TTL_MS, used: false };
  plans.set(id, record);
  return { ok: true, planId: id, label: plan.label, danger: plan.danger,
    packages: plan.packages, command: plan.command, terminalCommand: plan.terminalCommand,
    simulation, cacheInfo: cacheInfo && { totalBytes: cacheInfo.totalBytes, fileCount: cacheInfo.fileCount },
    warnings: core.planWarnings(plan, simulation, byName),
    pkexecAvailable: Boolean(pkexecPath()), expiresAt: record.expiresAt };
}

let executeBusy = false;
async function executePlan(planId) {
  // Main-process job claim (not renderer-only): two different plans must
  // never run apt/pkexec concurrently. Claimed synchronously, before the
  // plan is consumed, so a refused second plan stays valid for retry.
  if (executeBusy) return { ok: false, busy: true,
    error: 'Another package operation is already running. Wait for it to finish, then confirm this preview again.' };
  executeBusy = true;
  try { return await executePlanClaimed(planId); }
  finally { executeBusy = false; }
}
async function executePlanClaimed(planId) {
  if (typeof planId !== 'string' || !/^[0-9a-f-]{36}$/.test(planId))
    return { ok: false, error: 'Invalid plan.' };
  const record = plans.get(planId);
  if (!record) return { ok: false, error: 'This plan no longer exists. Create a new preview.' };
  if (record.used) return { ok: false, error: 'This plan was already executed. Create a new preview.' };
  if (Date.now() > record.expiresAt) {
    plans.delete(planId);
    return { ok: false, error: 'This preview expired after five minutes. Create a new preview so the system state is checked again.' };
  }
  const pkexec = pkexecPath();
  if (!pkexec) {
    return { ok: false, reason: 'pkexec-missing',
      error: 'The system administrator prompt (pkexec) is not available on this system, so PackageForge will not run the change itself. You can run the exact command in a terminal instead.',
      terminalCommand: record.plan.terminalCommand };
  }
  record.used = true;
  plans.delete(planId);
  const r = await run(pkexec, record.plan.argv, 30 * 60 * 1000, 400_000);
  installedCache = null; cleanupCache = null; upgradeSimCache = null;
  // Read-back verification: re-read the package state and check every
  // planned package (never only the first) before claiming success.
  let verification = null;
  if (r.code === 0) {
    try {
      const state = {};
      if (record.plan.action === 'cache-clean') state.cacheFileCount = (await cacheScan()).fileCount;
      else if (record.plan.action !== 'update' && record.plan.action !== 'cache-autoclean')
        state.packages = (await collectInstalled(true)).packages;
      verification = core.verifyPlanOutcome(record.plan, record.simulation, state);
    } catch { verification = { verified: null, checked: 0, failures: [] }; }
  }
  const verifyFailed = verification && verification.verified === false;
  return { ok: r.code === 0 && !verifyFailed, code: r.code, verification,
    output: `${r.out}\n${r.err}`.trim().slice(-6000),
    error: verifyFailed
      ? `The command reported success, but reading the package state back shows the change did not fully apply: ${verification.failures.join('; ')}. Review the output before retrying.`
      : r.code === 0 ? ''
      : (r.code === 126 || r.code === 127
        ? 'Administrator authorization was cancelled or refused. Nothing was changed by PackageForge.'
        : `The command finished with exit code ${r.code}. Read the output below before retrying.`) };
}

async function exportReport() {
  const installed = await collectInstalled();
  const report = {
    generatedBy: 'PackageForge by A.R.J', generatedAt: new Date().toISOString(),
    os: (await overview()).osName, summary: installed.summary,
    packages: installed.packages.map(p => ({ name: p.name, version: p.version,
      arch: p.arch, sizeBytes: p.sizeBytes, status: p.status, mark: p.mark, held: p.held })),
  };
  const choice = await dialog.showSaveDialog(win, {
    title: 'Export package report', defaultPath: 'packageforge-report.json',
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (choice.canceled || !choice.filePath) return { ok: false, error: 'Export cancelled.' };
  await fsp.writeFile(choice.filePath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  return { ok: true, path: choice.filePath };
}

/* ---- window and IPC ---- */
function senderIsOurs(event) {
  try {
    const url = event.senderFrame && event.senderFrame.url;
    return typeof url === 'string' && url.startsWith('file://') && url.endsWith('/index.html');
  } catch { return false; }
}
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, payload) => {
    if (!senderIsOurs(event)) return { ok: false, error: 'Rejected request from an unknown sender.' };
    try { return await fn(payload && typeof payload === 'object' ? payload : {}); }
    catch (e) { return { ok: false, error: `Unexpected error: ${String(e && e.message || e).slice(0, 300)}` }; }
  });
}

/* Back law (2026-12-17): closing the window asks Stay / Exit first,
   with stronger wording while work is running; a confirmed exit runs
   cleanup and waits for it, leaving no zombie processes. */
let backLawBusy = 0;
function backLawTrack(fn) {
  backLawBusy++;
  return Promise.resolve().then(fn).finally(() => { backLawBusy--; });
}
const backLaw = installBackLaw({
  app, dialog, ipcMain, appName: 'PackageForge',
  runningDetail: 'A package operation (apt/pkexec) is running. Stopping it mid-transaction can leave packages needing repair (for example: sudo dpkg --configure -a).',
  getRunning: () => backLawBusy > 0,
  cleanup: async () => {
    await killChildrenAndWait(children); plans.clear();
  },
});
function createWindow() {
  const smokeSize = process.env.PACKAGEFORGE_SMOKE === '1' &&
    /^\d+x\d+$/.test(process.env.PACKAGEFORGE_SMOKE_SIZE || '')
    ? process.env.PACKAGEFORGE_SMOKE_SIZE.split('x').map(Number) : null;
  win = new BrowserWindow({
    width: smokeSize ? smokeSize[0] : 1180, height: smokeSize ? smokeSize[1] : 800,
    minWidth: 380, minHeight: 520,
    title: 'PackageForge', icon: path.join(__dirname, 'icon-512.png'),
    backgroundColor: '#0a0a0c', autoHideMenuBar: true, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      webSecurity: true, allowRunningInsecureContent: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  backLaw.guard(win);
  win.loadFile(path.join(__dirname, 'index.html'));
  if (process.env.PACKAGEFORGE_SMOKE === '1') {
    win.webContents.once('did-finish-load', async () => {
      try {
        const journey = await win.webContents.executeJavaScript(`(async () => {
          const wait = ms => new Promise(r => setTimeout(r, ms));
          const waitFor = async (fn, label, timeout = 60000) => {
            const t0 = performance.now();
            while (performance.now() - t0 < timeout) {
              const v = fn();
              if (v) return { value: v, ms: Math.round(performance.now() - t0) };
              await wait(120);
            }
            throw new Error('timeout waiting for ' + label);
          };
          const out = { title: document.title, bridge: typeof window.packageForge,
            views: {}, errors: [] };
          const navTo = async view => {
            const t0 = performance.now();
            document.querySelector('[data-view="' + view + '"]').click();
            await waitFor(() => !document.querySelector('#content .loading') &&
              document.querySelector('#content').children.length > 0, view);
            await wait(250);
            out.views[view] = { ms: Math.round(performance.now() - t0),
              overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
              text: document.querySelector('#content').textContent.slice(0, 120) };
          };
          await waitFor(() => document.querySelectorAll('.nav-item').length === 8, 'nav');
          await waitFor(() => !document.querySelector('#content .loading'), 'overview load');
          out.views.overview = { ms: 0,
            overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
            text: document.querySelector('#content').textContent.slice(0, 160) };
          await navTo('installed');
          const filter = document.querySelector('input[type=search]');
          filter.value = 'lib'; filter.dispatchEvent(new Event('input', { bubbles: true }));
          await wait(700);
          out.installedFilterRows = document.querySelectorAll('#content tbody tr').length;
          filter.value = 'apt'; filter.dispatchEvent(new Event('input', { bubbles: true }));
          await wait(700);
          const detailBtn = [...document.querySelectorAll('#content button')]
            .find(b => b.textContent === 'Details');
          if (detailBtn) {
            detailBtn.click();
            const modal = await waitFor(() => document.querySelector('.modal'), 'detail modal');
            out.detailModal = modal.value.textContent.slice(0, 160);
            [...modal.value.querySelectorAll('button')].find(b => b.textContent === 'Close').click();
            await wait(300);
          }
          await navTo('search');
          const searchInput = document.querySelector('input[type=search]');
          searchInput.value = 'editor';
          [...document.querySelectorAll('#content button')].find(b => b.textContent === 'Search').click();
          await waitFor(() => !document.querySelector('#content .loading') &&
            document.querySelector('#content').textContent.length > 80, 'search results');
          out.searchText = document.querySelector('#content').textContent.slice(0, 200);
          const searchInput2 = document.querySelector('input[type=search]');
          searchInput2.value = '; rm -rf /';
          [...document.querySelectorAll('#content button')].find(b => b.textContent === 'Search').click();
          await wait(900);
          out.hostileSearchText = document.querySelector('#content').textContent.slice(0, 200);
          await navTo('updates');
          await navTo('cleanup');
          const orphanBtn = [...document.querySelectorAll('#content button')]
            .find(b => b.textContent.startsWith('Remove orphans') && !b.textContent.includes('configuration'));
          if (orphanBtn) {
            orphanBtn.click();
            const modal = await waitFor(() => document.querySelector('.modal'), 'confirm modal');
            const text = modal.value.textContent;
            const checkbox = modal.value.querySelector('input[type=checkbox]');
            const confirm = [...modal.value.querySelectorAll('button')]
              .find(b => /Confirm|Copy/.test(b.textContent));
            out.confirmFlow = { hasCommand: text.includes('apt-get autoremove'),
              confirmDisabledBeforeCheck: confirm.disabled, text: text.slice(0, 300) };
            checkbox.click();
            out.confirmFlow.confirmEnabledAfterCheck = !confirm.disabled;
            [...modal.value.querySelectorAll('button')].find(b => b.textContent === 'Cancel').click();
            await wait(300);
            out.confirmFlow.modalClosedAfterCancel = !document.querySelector('.modal');
          }
          await navTo('history');
          await navTo('guide');
          out.guideHasSafety = document.querySelector('#content').textContent.includes('Safety model');
          await navTo('pro');
          document.querySelector('#menuBtn').click();
          await wait(450);
          out.drawerToggleOverflowX =
            document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
          document.querySelector('#menuBtn').click();
          await wait(450);
          const back = document.querySelector('#backBtn');
          out.backVisible = !back.hidden;
          if (!back.hidden) { back.click(); await wait(600); }
          out.finalView = document.querySelector('#viewTitle').textContent;
          return out;
        })()`);
        const metrics = app.getAppMetrics();
        journey.processes = metrics.length;
        journey.workingSetMB = Math.round(
          metrics.reduce((a, m) => a + (m.memory ? m.memory.workingSetSize : 0), 0) / 1024);
        console.log('PACKAGEFORGE_SMOKE ' + JSON.stringify(journey));
      } catch (e) { console.log('PACKAGEFORGE_SMOKE_ERROR ' + String(e && e.stack || e)); }
      setTimeout(() => app.quit(), 400);
    });
  }
  win.on('closed', () => { win = null; });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(() => {
    handle('pf:overview', async () => ({ ok: true, data: await overview() }));
    handle('pf:installed', async p => {
      const installed = await collectInstalled(p.force === true);
      return { ok: true, packages: installed.packages, summary: installed.summary };
    });
    handle('pf:search', p => search(p.query));
    handle('pf:detail', p => detail(p.name));
    handle('pf:updates', async () => ({ ok: true, data: await updates() }));
    handle('pf:cleanup', async p => ({ ok: true, data: await cleanupAnalysis(p.force === true) }));
    handle('pf:upgrade-simulation', async () => ({ ok: true, data: await upgradeSimulation() }));
    handle('pf:history', async () => ({ ok: true,
      entries: core.parseAptHistory(await readText(HISTORY_FILE)) }));
    handle('pf:plan-create', p => createPlan(p.action, p.packages));
    handle('pf:plan-execute', p => backLawTrack(() => executePlan(p.planId)));
    handle('pf:export', () => exportReport());
    handle('pf:open-homepage', async () => {
      await shell.openExternal('https://github.com/ARJ-CODEX');
      return { ok: true };
    });
    createWindow();
    app.on('activate', () => { if (!win) createWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    for (const child of children) killChildTree(child, 'SIGKILL');
    children.clear(); plans.clear();
  });
}
