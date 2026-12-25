'use strict';
/* PackageForge core: pure parsers, validators, and plan building.
   No process execution lives here, so every function is unit-testable.
   Owner: A.R.J. FORGE brand. */

function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let v = n, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* Debian package names: at least two characters, lowercase letters, digits,
   plus, hyphen, and period, starting with a letter or digit. An optional
   architecture qualifier (name:amd64) is accepted where stated. */
const PKG_RE = /^[a-z0-9][a-z0-9+.-]+$/;
const ARCH_RE = /^[a-z0-9][a-z0-9-]*$/;
function validatePackageName(name, allowArch = true) {
  if (typeof name !== 'string' || name.length < 2 || name.length > 128) return false;
  if (name.includes('..') || name.startsWith('-') || name.endsWith('.') || name.endsWith('-')) return false;
  const parts = name.split(':');
  if (parts.length > 2) return false;
  if (!PKG_RE.test(parts[0])) return false;
  if (parts.length === 2) return allowArch && ARCH_RE.test(parts[1]);
  return true;
}
function baseName(name) { return String(name || '').split(':')[0]; }

/* Search text is passed as one argv element, never to a shell. It still must
   not look like an option or carry control characters. */
function validateSearchQuery(q) {
  if (typeof q !== 'string') return false;
  const t = q.trim();
  if (t.length < 2 || t.length > 80) return false;
  if (t.startsWith('-')) return false;
  return /^[A-Za-z0-9][A-Za-z0-9 +.\-_]*$/.test(t);
}

/* Packages whose removal can break the package system or the running system.
   PackageForge refuses to plan their removal or purge (fail closed), even
   though the system tools might allow it with extra flags. */
const PROTECTED = new Set([
  'apt', 'dpkg', 'libc6', 'systemd', 'systemd-sysv', 'init', 'bash', 'dash',
  'coreutils', 'util-linux', 'login', 'passwd', 'sudo', 'packageforge',
  'base-files', 'base-passwd', 'debianutils', 'grep', 'sed', 'tar', 'gzip',
  'ubuntu-minimal', 'ubuntu-standard', 'linux-image-generic',
]);
function isProtected(pkg) {
  if (!pkg) return true;
  if (pkg.essential) return true;
  if (pkg.priority === 'required') return true;
  return PROTECTED.has(baseName(pkg.name));
}

/* dpkg-query TSV: Package, Version, Architecture, Installed-Size (KiB),
   db:Status-Abbrev, Section, Priority, Essential, binary:Summary */
function parseDpkgQuery(text) {
  const rows = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    const f = line.split('\t');
    if (f.length < 5) continue;
    const name = f[0].trim();
    if (!validatePackageName(name)) continue;
    const abbrev = (f[4] || '').trim();
    const sizeKiB = Number(f[3]);
    rows.push({
      name,
      version: (f[1] || '').trim().slice(0, 128),
      arch: (f[2] || '').trim().slice(0, 32),
      sizeBytes: Number.isFinite(sizeKiB) && sizeKiB > 0 ? Math.round(sizeKiB * 1024) : 0,
      status: abbrev.slice(0, 8),
      installed: abbrev.startsWith('ii'),
      residualConfig: abbrev.startsWith('rc'),
      section: (f[5] || '').trim().slice(0, 64),
      priority: (f[6] || '').trim().slice(0, 32),
      essential: (f[7] || '').trim() === 'yes',
      summary: (f[8] || '').trim().slice(0, 300),
    });
  }
  return rows;
}

function parseNameList(text) {
  const out = new Set();
  for (const line of String(text || '').split('\n')) {
    const name = line.trim();
    if (validatePackageName(name)) out.add(name);
  }
  return out;
}

/* "name/suite version arch [upgradable from: old]" */
function parseUpgradable(text) {
  const rows = [];
  for (const line of String(text || '').split('\n')) {
    const m = line.trim().match(/^([a-z0-9][a-z0-9+.-]*)\/(\S+)\s+(\S+)\s+(\S+)\s+\[upgradable from:\s*([^\]]+)\]/);
    if (!m || !validatePackageName(m[1])) continue;
    rows.push({ name: m[1], suite: m[2].slice(0, 80), version: m[3].slice(0, 128),
      arch: m[4].slice(0, 32), fromVersion: m[5].trim().slice(0, 128) });
  }
  return rows;
}

/* apt-cache search output: "name - short description" */
function parseSearchResults(text, limit = 300) {
  const rows = [];
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^([a-z0-9][a-z0-9+.-]*)\s+-\s+(.*)$/);
    if (!m || !validatePackageName(m[1])) continue;
    rows.push({ name: m[1], summary: m[2].trim().slice(0, 300) });
    if (rows.length >= limit) break;
  }
  return rows;
}

/* First stanza of apt-cache show / dpkg-query -s style output. */
function parseShowStanza(text) {
  const fields = {};
  let key = null;
  for (const raw of String(text || '').split('\n')) {
    if (!raw.trim()) { if (Object.keys(fields).length) break; continue; }
    if (/^\s/.test(raw) && key) { fields[key] += '\n' + raw.trim(); continue; }
    const i = raw.indexOf(':');
    if (i <= 0) continue;
    key = raw.slice(0, i).trim();
    fields[key] = raw.slice(i + 1).trim();
  }
  const pick = k => (fields[k] || '').slice(0, 4000);
  return {
    name: pick('Package'), version: pick('Version'), arch: pick('Architecture'),
    section: pick('Section'), priority: pick('Priority'), essential: pick('Essential') === 'yes',
    maintainer: pick('Maintainer').slice(0, 200),
    installedSizeKiB: Number(fields['Installed-Size']) || 0,
    downloadSizeBytes: Number(fields.Size) || 0,
    depends: pick('Depends'), recommends: pick('Recommends'), conflicts: pick('Conflicts'),
    description: pick('Description'),
  };
}

function parsePolicy(text) {
  const installed = (String(text || '').match(/^\s*Installed:\s*(\S+)/m) || [])[1] || '';
  const candidate = (String(text || '').match(/^\s*Candidate:\s*(\S+)/m) || [])[1] || '';
  return { installed: installed === '(none)' ? '' : installed.slice(0, 128),
           candidate: candidate === '(none)' ? '' : candidate.slice(0, 128) };
}

/* apt-get --simulate output: Inst/Remv/Conf lines plus the summary line. */
function parseSimulation(text) {
  const install = [], remove = [], configure = [];
  let summary = null;
  for (const line of String(text || '').split('\n')) {
    let m = line.match(/^Inst\s+(\S+)(?:\s+\[([^\]]*)\])?(?:\s+\(([^)]*)\))?/);
    if (m && validatePackageName(m[1])) {
      install.push({ name: m[1], fromVersion: (m[2] || '').slice(0, 128),
        toVersion: (m[3] || '').trim().split(/\s+/)[0].slice(0, 128) });
      continue;
    }
    m = line.match(/^Remv\s+(\S+)(?:\s+\[([^\]]*)\])?/);
    if (m && validatePackageName(m[1])) {
      remove.push({ name: m[1], fromVersion: (m[2] || '').slice(0, 128) });
      continue;
    }
    m = line.match(/^Conf\s+(\S+)/);
    if (m && validatePackageName(m[1])) {
      if (configure.length < 1000) configure.push(m[1]);
      continue;
    }
    m = line.match(/^(\d+) upgraded, (\d+) newly installed, (\d+) to remove and (\d+) not upgraded/);
    if (m) summary = { upgraded: Number(m[1]), newlyInstalled: Number(m[2]),
      toRemove: Number(m[3]), notUpgraded: Number(m[4]) };
  }
  return { install, remove, configure, summary };
}

/* APT history: dates and package changes only. The Commandline field is
   deliberately dropped; it can contain unrelated local detail. */
function parseAptHistory(text, limit = 60) {
  const entries = [];
  let cur = null;
  const flush = () => { if (cur && cur.startDate) entries.push(cur); cur = null; };
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^([A-Za-z-]+):\s*(.*)$/);
    if (!m) { if (!line.trim()) flush(); continue; }
    const [, key, value] = m;
    if (key === 'Start-Date') { flush(); cur = { startDate: value.trim().slice(0, 40), changes: [] }; }
    else if (!cur) continue;
    else if (key === 'End-Date') cur.endDate = value.trim().slice(0, 40);
    else if (['Install', 'Upgrade', 'Remove', 'Purge', 'Downgrade', 'Reinstall'].includes(key)) {
      const names = value.split(/,\s*(?=[a-z0-9][a-z0-9+.-]*:)/)
        .map(part => (part.match(/^([a-z0-9][a-z0-9+.-]*)(?::[a-z0-9-]+)?\s*\(([^)]*)\)/) || []))
        .filter(x => x[1] && validatePackageName(x[1]))
        .map(x => ({ name: x[1], detail: (x[2] || '').slice(0, 160) }));
      if (names.length && cur.changes.length < 20)
        cur.changes.push({ kind: key, packages: names.slice(0, 200) });
    }
  }
  flush();
  return entries.slice(-limit).reverse();
}

function summarize(packages, manual, auto, held) {
  const installed = packages.filter(p => p.installed);
  return {
    installedCount: installed.length,
    residualCount: packages.filter(p => p.residualConfig).length,
    totalSizeBytes: installed.reduce((a, p) => a + (p.sizeBytes || 0), 0),
    manualCount: installed.filter(p => manual.has(p.name)).length,
    autoCount: installed.filter(p => auto.has(p.name)).length,
    heldCount: installed.filter(p => held.has(p.name)).length,
    essentialCount: installed.filter(p => p.essential).length,
  };
}

function filterPackages(packages, { query = '', mark = 'all', manual = new Set(), auto = new Set(), held = new Set() } = {}) {
  const q = String(query).trim().toLowerCase().slice(0, 120);
  return packages.filter(p => {
    if (mark === 'manual' && !manual.has(p.name)) return false;
    if (mark === 'auto' && !auto.has(p.name)) return false;
    if (mark === 'held' && !held.has(p.name)) return false;
    if (mark === 'residual' && !p.residualConfig) return false;
    if (mark === 'installed' && !p.installed) return false;
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || (p.summary || '').toLowerCase().includes(q) ||
      (p.section || '').toLowerCase().includes(q);
  });
}

function sortPackages(packages, sort = 'name') {
  const rows = [...packages];
  if (sort === 'size-desc') rows.sort((a, b) => b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name));
  else if (sort === 'size-asc') rows.sort((a, b) => a.sizeBytes - b.sizeBytes || a.name.localeCompare(b.name));
  else if (sort === 'section') rows.sort((a, b) => (a.section || '').localeCompare(b.section || '') || a.name.localeCompare(b.name));
  else rows.sort((a, b) => a.name.localeCompare(b.name));
  return rows;
}

/* Installed kernel images other than the running one. Information only:
   PackageForge never plans kernel removal on its own. */
function oldKernels(packages, runningRelease) {
  const running = String(runningRelease || '');
  // Exact release match only: a substring test would also hide a different
  // kernel whose name merely contains the running release (for example a
  // -64k variant), and would hide every kernel if the release were empty.
  const isRunning = name => running !== '' &&
    (name === `linux-image-${running}` || name === `linux-image-unsigned-${running}`);
  return packages.filter(p => p.installed && /^linux-image-\d/.test(p.name) &&
    !isRunning(p.name)).map(p => ({ name: p.name, version: p.version, sizeBytes: p.sizeBytes }));
}

/* ---- Action plans -------------------------------------------------------
   Every change is a named action with an exact argv. The renderer can only
   request an action and package names; it can never supply a command. */
const CONFFOLD = '-oDpkg::Options::=--force-confold';
const ACTIONS = {
  install:        { label: 'Install', needsPackages: true, maxPackages: 50, simulate: true, danger: false,
                    argv: pkgs => ['apt-get', 'install', '-y', CONFFOLD, '--', ...pkgs] },
  remove:         { label: 'Remove', needsPackages: true, maxPackages: 50, simulate: true, danger: true,
                    argv: pkgs => ['apt-get', 'remove', '-y', CONFFOLD, '--', ...pkgs] },
  purge:          { label: 'Purge (remove with configuration)', needsPackages: true, maxPackages: 50, simulate: true, danger: true,
                    argv: pkgs => ['apt-get', 'purge', '-y', CONFFOLD, '--', ...pkgs] },
  upgrade:        { label: 'Upgrade all upgradable packages', needsPackages: false, simulate: true, danger: false,
                    argv: () => ['apt-get', 'upgrade', '-y', CONFFOLD] },
  'upgrade-one':  { label: 'Upgrade package', needsPackages: true, maxPackages: 50, simulate: true, danger: false,
                    argv: pkgs => ['apt-get', 'install', '-y', CONFFOLD, '--only-upgrade', '--', ...pkgs] },
  update:         { label: 'Refresh package lists', needsPackages: false, simulate: false, danger: false,
                    argv: () => ['apt-get', 'update'] },
  autoremove:     { label: 'Remove orphaned automatic packages', needsPackages: false, simulate: true, danger: true,
                    argv: () => ['apt-get', 'autoremove', '-y', CONFFOLD] },
  'autoremove-purge': { label: 'Remove orphaned automatic packages with configuration', needsPackages: false, simulate: true, danger: true,
                    argv: () => ['apt-get', 'autoremove', '--purge', '-y', CONFFOLD] },
  'cache-clean':  { label: 'Clear downloaded package cache', needsPackages: false, simulate: false, danger: false,
                    argv: () => ['apt-get', 'clean'] },
  'cache-autoclean': { label: 'Clear obsolete cached packages', needsPackages: false, simulate: false, danger: false,
                    argv: () => ['apt-get', 'autoclean'] },
  'residual-purge': { label: 'Purge residual configuration', needsPackages: true, maxPackages: 2000, simulate: false, danger: true,
                    argv: pkgs => ['dpkg', '--purge', '--', ...pkgs] },
  'mark-manual':  { label: 'Mark as manually installed', needsPackages: true, maxPackages: 50, simulate: false, danger: false,
                    argv: pkgs => ['apt-mark', 'manual', '--', ...pkgs] },
  'mark-auto':    { label: 'Mark as automatically installed', needsPackages: true, maxPackages: 50, simulate: false, danger: false,
                    argv: pkgs => ['apt-mark', 'auto', '--', ...pkgs] },
  hold:           { label: 'Hold at current version', needsPackages: true, maxPackages: 50, simulate: false, danger: false,
                    argv: pkgs => ['apt-mark', 'hold', '--', ...pkgs] },
  unhold:         { label: 'Release hold', needsPackages: true, maxPackages: 50, simulate: false, danger: false,
                    argv: pkgs => ['apt-mark', 'unhold', '--', ...pkgs] },
};

function shellQuote(arg) {
  const s = String(arg);
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}
function commandPreview(argv, usePkexec = true) {
  return (usePkexec ? ['pkexec', ...argv] : argv).map(shellQuote).join(' ');
}

/* Validate a plan request from the renderer. Returns {ok, ...} and fails
   closed on anything unexpected. knownPackages, when given, is a Map of
   name -> package record used for protected-package checks. */
function validatePlanRequest(action, packages, knownPackages = null) {
  // hasOwn, not a plain lookup: 'constructor'/'toString'/'__proto__' would
  // otherwise resolve through the prototype chain and crash on spec.argv.
  const spec = typeof action === 'string' && Object.hasOwn(ACTIONS, action)
    ? ACTIONS[action] : null;
  if (!spec) return { ok: false, error: 'Unknown action.' };
  let pkgs = [];
  if (spec.needsPackages) {
    if (!Array.isArray(packages) || packages.length === 0)
      return { ok: false, error: 'Select at least one package.' };
    if (packages.length > (spec.maxPackages || 50))
      return { ok: false, error: `Too many packages in one plan (maximum ${spec.maxPackages || 50}).` };
    const seen = new Set();
    for (const name of packages) {
      if (!validatePackageName(name)) return { ok: false, error: `Invalid package name: ${String(name).slice(0, 60)}` };
      if (!seen.has(name)) { seen.add(name); pkgs.push(name); }
    }
    if (knownPackages) {
      const recordOf = name => knownPackages.get(name) || knownPackages.get(baseName(name));
      for (const name of pkgs) {
        const record = recordOf(name);
        if (action === 'remove' || action === 'purge') {
          if (!record || (!record.installed && !(action === 'purge' && record.residualConfig)))
            return { ok: false, error: `${name} is not installed, so it cannot be removed.` };
          if (isProtected(record))
            return { ok: false, error: `${name} is essential or protected. PackageForge will not remove it.` };
        } else if (action === 'residual-purge') {
          if (!record || !record.residualConfig)
            return { ok: false, error: `${name} has no residual configuration to purge.` };
        } else if (['mark-manual', 'mark-auto', 'hold', 'unhold', 'upgrade-one'].includes(action)) {
          // Fail before the administrator prompt, not after it: these only
          // make sense for a package that is actually installed.
          if (!record || !record.installed)
            return { ok: false, error: `${name} is not installed, so this change does not apply.` };
        }
      }
    }
  } else if (packages != null && (!Array.isArray(packages) || packages.length !== 0)) {
    return { ok: false, error: 'This action does not take package names.' };
  }
  const argv = spec.argv(pkgs);
  return { ok: true, action, label: spec.label, danger: spec.danger,
    needsSimulation: spec.simulate, packages: pkgs, argv,
    command: commandPreview(argv, true), terminalCommand: commandPreview(argv, false) };
}

/* Simulation argv for a validated plan, or null when not applicable. */
function simulationArgv(plan) {
  if (!plan || !plan.needsSimulation) return null;
  const pkgs = plan.packages || [];
  switch (plan.action) {
    case 'install': return ['apt-get', '--simulate', 'install', '--', ...pkgs];
    case 'upgrade-one': return ['apt-get', '--simulate', 'install', '--only-upgrade', '--', ...pkgs];
    case 'remove': return ['apt-get', '--simulate', 'remove', '--', ...pkgs];
    case 'purge': return ['apt-get', '--simulate', 'purge', '--', ...pkgs];
    case 'upgrade': return ['apt-get', '--simulate', 'upgrade'];
    case 'autoremove': return ['apt-get', '--simulate', 'autoremove'];
    case 'autoremove-purge': return ['apt-get', '--simulate', 'autoremove', '--purge'];
    default: return null;
  }
}

/* Warnings derived from a simulation, shown before confirmation. */
function planWarnings(plan, simulation, knownPackages = null) {
  const warnings = [];
  if (!plan) return warnings;
  if (plan.action === 'purge' || plan.action === 'autoremove-purge' || plan.action === 'residual-purge')
    warnings.push('Purge also deletes system configuration files for the listed packages. User data in home folders is not touched.');
  if (simulation && simulation.remove.length) {
    // For orphan cleanup the simulated removals ARE the plan, not extras.
    const planned = new Set((plan.packages || []).map(baseName));
    const extra = (plan.action === 'autoremove' || plan.action === 'autoremove-purge')
      ? [] : simulation.remove.filter(r => !planned.has(baseName(r.name)));
    if (extra.length)
      warnings.push(`${extra.length} additional package(s) would be removed to satisfy dependencies. Review the full list below.`);
    if (knownPackages) {
      const protectedHit = simulation.remove.filter(r => {
        // Simulation names may be arch-qualified ('apt:amd64') while the
        // known-package map is keyed by the dpkg name; check both.
        const rec = knownPackages.get(r.name) || knownPackages.get(baseName(r.name));
        return rec && isProtected(rec);
      });
      if (protectedHit.length)
        warnings.push(`This plan would remove protected package(s): ${protectedHit.map(r => r.name).join(', ')}. PackageForge will refuse to run it.`);
    }
  }
  if (plan.action === 'upgrade')
    warnings.push('Upgrade uses the package lists already on this system. Refresh the lists first if they are old.');
  if (plan.action === 'cache-clean')
    warnings.push('Clearing the cache deletes downloaded .deb files only. Installed packages are not affected, but reinstalling later needs a new download.');
  if (plan.action === 'mark-auto')
    warnings.push('A package marked automatic can be removed by a later orphan cleanup if nothing depends on it.');
  return warnings;
}
function simulationBlocksPlan(plan, simulation, knownPackages = null) {
  if (!simulation || !knownPackages) return false;
  if (!['remove', 'purge', 'autoremove', 'autoremove-purge', 'upgrade', 'install', 'upgrade-one'].includes(plan.action)) return false;
  // Every simulated action is blocked when it would remove a protected
  // package as a side effect -- install included (a conflicting install
  // can propose removing one), exactly as the guide promises.
  return simulation.remove.some(r => {
    const rec = knownPackages.get(r.name) || knownPackages.get(baseName(r.name));
    return rec && isProtected(rec);
  });
}

/* Read-back verification after a plan executes. Checks EVERY planned
   package against freshly read state (never a sample of one). Returns
   {verified: true|false|null, checked, failures[]}; verified is null when
   the outcome cannot be proven from package state alone (list refresh,
   autoclean), so callers must not claim more than the exit code there. */
function verifyPlanOutcome(plan, simulation, state = {}) {
  const action = plan && plan.action;
  const pkgs = (plan && plan.packages) || [];
  const byName = new Map((state.packages || []).map(p => [p.name, p]));
  const rec = name => byName.get(name) || byName.get(baseName(name));
  const failures = [];
  let checked = 0, failureCount = 0;
  // Every package is checked; only the reported list is capped so a
  // 2000-package plan cannot produce an unbounded error message.
  const expect = (name, ok, what) => {
    checked++;
    if (!ok) { failureCount++; if (failures.length < 20) failures.push(`${name} ${what}`); }
  };
  const simRemove = simulation && Array.isArray(simulation.remove) ? simulation.remove.map(r => r.name) : [];
  const simInstall = simulation && Array.isArray(simulation.install) ? simulation.install.map(r => r.name) : [];
  switch (action) {
    case 'install': case 'upgrade-one':
      for (const n of pkgs) expect(n, !!(rec(n) && rec(n).installed), 'is not installed');
      break;
    case 'remove':
      for (const n of pkgs) expect(n, !(rec(n) && rec(n).installed), 'is still installed');
      break;
    case 'purge': case 'residual-purge':
      for (const n of pkgs) expect(n, !rec(n) || (!rec(n).installed && !rec(n).residualConfig),
        'still has installed or residual-configuration state');
      break;
    case 'mark-manual':
      for (const n of pkgs) expect(n, !!(rec(n) && rec(n).mark === 'manual'), 'is not marked manual');
      break;
    case 'mark-auto':
      for (const n of pkgs) expect(n, !!(rec(n) && rec(n).mark === 'auto'), 'is not marked automatic');
      break;
    case 'hold':
      for (const n of pkgs) expect(n, !!(rec(n) && rec(n).held), 'is not held');
      break;
    case 'unhold':
      for (const n of pkgs) expect(n, !(rec(n) && rec(n).held), 'is still held');
      break;
    case 'autoremove': case 'autoremove-purge':
      for (const n of simRemove) expect(n, !(rec(n) && rec(n).installed), 'is still installed');
      break;
    case 'upgrade':
      for (const n of simInstall) expect(n, !!(rec(n) && rec(n).installed), 'is not installed after upgrade');
      break;
    case 'cache-clean':
      checked = 1;
      if (state.cacheFileCount !== 0) {
        failureCount++;
        failures.push(`package cache still holds ${state.cacheFileCount} file(s)`);
      }
      break;
    default:
      return { verified: null, checked: 0, failures: [] };
  }
  if (!checked) return { verified: null, checked: 0, failures: [] };
  if (failureCount > failures.length)
    failures.push(`and ${failureCount - failures.length} more`);
  return { verified: failureCount === 0, checked, failures };
}

module.exports = { formatBytes, clamp, escapeHtml, validatePackageName, baseName,
  validateSearchQuery, PROTECTED, isProtected, parseDpkgQuery, parseNameList,
  parseUpgradable, parseSearchResults, parseShowStanza, parsePolicy,
  parseSimulation, parseAptHistory, summarize, filterPackages, sortPackages,
  oldKernels, ACTIONS, shellQuote, commandPreview, validatePlanRequest,
  simulationArgv, planWarnings, simulationBlocksPlan, verifyPlanOutcome };
