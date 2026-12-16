/* PackageForge real-usage simulation by A.R.J.
   Read-only journeys against the real system package data: list/search,
   updates check, size/orphan/cache analysis, cleanup preview (simulation
   only), confirmation-plan construction without execution, hostile inputs,
   and list-freshness/offline behavior. Nothing is installed, removed, or
   executed with privileges. Run: node tools/simulate.mjs */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const core = createRequire(import.meta.url)(path.join(root, 'core.js'));
const results = [];
function step(name, fn) {
  const t0 = process.hrtime.bigint();
  const detail = fn();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  results.push({ name, ms: Math.round(ms), detail });
  console.log(`${name}: ${Math.round(ms)} ms — ${detail}`);
}
function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 32_000_000,
    env: { ...process.env, LC_ALL: 'C' } });
  return r;
}

console.log(`PackageForge simulation, ${new Date().toISOString()}`);
console.log(`node ${process.version}, platform ${process.platform} ${process.arch}`);

let packages = [], byName = new Map();
step('list installed (dpkg-query, real data)', () => {
  const fmt = '${Package}\t${Version}\t${Architecture}\t${Installed-Size}\t${db:Status-Abbrev}\t${Section}\t${Priority}\t${Essential}\t${binary:Summary}\n';
  const r = run('dpkg-query', ['-W', `-f=${fmt}`]);
  packages = core.parseDpkgQuery(r.stdout);
  byName = new Map(packages.map(p => [p.name, p]));
  return `${packages.length} packages parsed, exit ${r.status}`;
});
step('marks (manual/auto/held)', () => {
  const manual = core.parseNameList(run('apt-mark', ['showmanual']).stdout);
  const auto = core.parseNameList(run('apt-mark', ['showauto']).stdout);
  const held = core.parseNameList(run('apt-mark', ['showhold']).stdout);
  const s = core.summarize(packages, manual, auto, held);
  return JSON.stringify({ ...s, totalSize: core.formatBytes(s.totalSizeBytes) });
});
step('filter + sort like the Installed view', () => {
  const rows = core.sortPackages(core.filterPackages(packages, { query: 'lib' }), 'size-desc');
  return `${rows.length} matches for "lib", largest ${rows[0].name} ${core.formatBytes(rows[0].sizeBytes)}`;
});
step('search available (apt-cache, local lists)', () => {
  const r = run('apt-cache', ['search', '--', 'editor']);
  const rows = core.parseSearchResults(r.stdout, 301);
  return `${rows.length} results (cap 300 shown), exit ${r.status}`;
});
step('updates check (apt list --upgradable)', () => {
  const r = run('apt', ['list', '--upgradable']);
  const rows = core.parseUpgradable(r.stdout);
  return `${rows.length} upgradable in local lists`;
});
step('orphan analysis (apt-get --simulate autoremove)', () => {
  const r = run('apt-get', ['--simulate', 'autoremove']);
  const sim = core.parseSimulation(r.stdout);
  const bytes = sim.remove.reduce((a, x) => a + (byName.get(x.name)?.sizeBytes || 0), 0);
  return `${sim.remove.length} orphan(s), ${core.formatBytes(bytes)}: ${sim.remove.map(x => x.name).join(', ') || 'none'}`;
});
step('cache analysis (Rust scanner)', () => {
  const r = run(path.join(root, 'bin', 'packageforge-scan'), ['cache', '/var/cache/apt/archives']);
  const lines = r.stdout.trim().split('\n').filter(Boolean);
  const total = JSON.parse(lines[lines.length - 1]);
  return `${total.files} .deb files, ${core.formatBytes(total.bytes)}`;
});
step('residual configuration', () => {
  const rows = packages.filter(p => p.residualConfig);
  return `${rows.length}: ${rows.map(p => p.name).join(', ') || 'none'}`;
});
step('cleanup preview plan (no execution)', () => {
  const plan = core.validatePlanRequest('autoremove', [], byName);
  return `ok=${plan.ok}, command="${plan.command}"`;
});
step('install preview plan for a real candidate (no execution)', () => {
  const plan = core.validatePlanRequest('install', ['hello'], byName);
  const sim = run('apt-get', ['--simulate', 'install', '--', 'hello']);
  const parsed = core.parseSimulation(sim.stdout);
  return `plan ok=${plan.ok}, simulation exit ${sim.status}, ` +
    (parsed.summary ? JSON.stringify(parsed.summary) : 'no summary (lists may lack the package)');
});
step('protected removal refused', () => {
  const a = core.validatePlanRequest('remove', ['apt'], byName);
  const b = core.validatePlanRequest('purge', ['dpkg'], byName);
  return `apt remove ok=${a.ok} (${a.error}); dpkg purge ok=${b.ok}`;
});
step('hostile inputs refused', () => {
  const cases = ['hello; rm -rf /', '$(id)', '-oProxyCommand=id', '../etc/passwd',
    'hello\nrm -rf /', '--force-yes', 'a'.repeat(300)];
  const refused = cases.filter(c => !core.validatePlanRequest('install', [c], byName).ok);
  const searchRefused = ['; rm -rf /', '--names-only', 'a|id']
    .filter(c => !core.validateSearchQuery(c));
  return `${refused.length}/${cases.length} package attacks refused, ${searchRefused.length}/3 search attacks refused`;
});
step('offline / list freshness state', () => {
  let lists = [];
  try { lists = fs.readdirSync('/var/lib/apt/lists').filter(n => n.endsWith('_Packages')); } catch {}
  return lists.length
    ? `${lists.length} package list file(s) present; search/updates work offline from local lists, refresh needs network`
    : 'no package lists; app reports empty lists and offers refresh (needs network), inspection still works';
});
step('history parse (command lines dropped)', () => {
  let text = '';
  try { text = fs.readFileSync('/var/log/apt/history.log', 'utf8'); } catch {}
  const entries = core.parseAptHistory(text);
  return `${entries.length} transactions, commandline leaked: ${JSON.stringify(entries).includes('Commandline')}`;
});
const mem = process.memoryUsage();
console.log(`memory: rss ${Math.round(mem.rss / 1048576)} MB, heapUsed ${Math.round(mem.heapUsed / 1048576)} MB`);
console.log('simulation complete: no package was installed, removed, or executed with privileges');
