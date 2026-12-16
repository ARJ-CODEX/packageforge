import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const core = require(path.join(root, 'core.js'));
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

/* ---------- validators: hostile input ---------- */
test('package name validation accepts real names, rejects hostile ones', () => {
  for (const ok of ['apt', 'libstdc++6', 'g++', 'python3.12', 'linux-image-6.8.0-31-generic', 'foo:amd64', 'a1'])
    assert.equal(core.validatePackageName(ok), true, ok);
  for (const bad of ['', 'a', '-rf', '--force', 'Apt', 'apt;rm -rf /', 'apt $(id)', 'apt`id`',
      'apt|cat', 'apt&&id', '../etc/passwd', 'apt/../x', 'apt name', 'apt\nrm', "apt'quote",
      'apt"quote', 'apt:', ':amd64', 'apt:amd64:extra', 'apt..x', 'apt-', '.apt', 'apt.',
      'a'.repeat(200), null, undefined, 42, {}, ['apt'], 'apt\0x', '-oProxyCommand=id'])
    assert.equal(core.validatePackageName(bad), false, JSON.stringify(bad));
});

test('search query validation', () => {
  for (const ok of ['editor', 'python3 dev', 'lib-foo', 'c++', 'a.b'])
    assert.equal(core.validateSearchQuery(ok), true, ok);
  for (const bad of ['', 'a', '-e', '--names-only', 'a;id', 'a|id', 'a$(id)', 'a`id`',
      'a\nb', "a'b", 'x'.repeat(100), null, 5])
    assert.equal(core.validateSearchQuery(bad), false, JSON.stringify(bad));
});

/* ---------- parsers ---------- */
const DPKG = [
  'apt\t2.8.4\tamd64\t4108\tii \tadmin\trequired\tno\tcommandline package manager',
  'dpkg\t1.22.6\tamd64\t6238\tii \tadmin\trequired\tyes\tDebian package management system',
  'hello\t2.10\tamd64\t100\tii \tdevel\toptional\tno\t<hello> & "friends"',
  'oldpkg\t1.0\tamd64\t50\trc \tlibs\toptional\tno\tremoved, config remains',
  'bad;name\t1.0\tamd64\t1\tii \tx\toptional\tno\thostile row',
  'truncated\t1.0',
  '',
].join('\n');

test('dpkg-query parsing incl. hostile and truncated rows', () => {
  const rows = core.parseDpkgQuery(DPKG);
  assert.equal(rows.length, 4);
  const apt = rows.find(r => r.name === 'apt');
  assert.equal(apt.sizeBytes, 4108 * 1024);
  assert.equal(apt.installed, true);
  assert.equal(rows.find(r => r.name === 'oldpkg').residualConfig, true);
  assert.equal(rows.find(r => r.name === 'dpkg').essential, true);
  assert.equal(core.parseDpkgQuery('').length, 0);
  assert.equal(core.parseDpkgQuery(null).length, 0);
  assert.equal(core.parseDpkgQuery('\x00\x01 garbage\n'.repeat(1000)).length, 0);
});

test('upgradable, search, policy, show parsing', () => {
  const up = core.parseUpgradable(
    'Listing...\nfoo/noble-updates 2.0 amd64 [upgradable from: 1.0]\n' +
    'bar;evil/noble 3.0 amd64 [upgradable from: 2.0]\n');
  assert.deepEqual(up, [{ name: 'foo', suite: 'noble-updates', version: '2.0', arch: 'amd64', fromVersion: '1.0' }]);
  const search = core.parseSearchResults('foo - a tool\nbar - another <b>tool</b>\nnot a result\n');
  assert.equal(search.length, 2);
  assert.equal(search[1].summary, 'another <b>tool</b>');
  assert.deepEqual(core.parsePolicy('foo:\n  Installed: 1.0\n  Candidate: 2.0\n'),
    { installed: '1.0', candidate: '2.0' });
  assert.deepEqual(core.parsePolicy('  Installed: (none)\n  Candidate: (none)\n'),
    { installed: '', candidate: '' });
  const stanza = core.parseShowStanza(
    'Package: foo\nVersion: 2.0\nInstalled-Size: 2048\nSize: 500000\n' +
    'Depends: libc6 (>= 2.35), bar\nDescription: Short line\n Long description here.\n\nPackage: other\n');
  assert.equal(stanza.name, 'foo');
  assert.equal(stanza.installedSizeKiB, 2048);
  assert.match(stanza.description, /Long description/);
});

test('simulation parsing', () => {
  const sim = core.parseSimulation([
    'Reading package lists... Done',
    'The following packages will be REMOVED:',
    '  libfoo',
    '0 upgraded, 1 newly installed, 1 to remove and 2 not upgraded.',
    'Inst newpkg (1.0 Ubuntu:24.04/noble [amd64])',
    'Inst upgpkg [1.0] (2.0 Ubuntu:24.04/noble [amd64])',
    'Remv libfoo [3.0]',
    'Conf newpkg (1.0 Ubuntu:24.04/noble [amd64])',
    'Inst evil;name (1.0)',
  ].join('\n'));
  assert.deepEqual(sim.summary, { upgraded: 0, newlyInstalled: 1, toRemove: 1, notUpgraded: 2 });
  assert.equal(sim.install.length, 2);
  assert.equal(sim.install[1].fromVersion, '1.0');
  assert.equal(sim.remove[0].name, 'libfoo');
});

test('history parsing drops command lines', () => {
  const entries = core.parseAptHistory([
    'Start-Date: 2026-12-16  10:00:00',
    "Commandline: apt-get install secret-token-abc",
    'Install: foo:amd64 (1.0), bar:amd64 (2.0, automatic)',
    'End-Date: 2026-12-16  10:00:05',
    '',
    'Start-Date: 2026-12-16  11:00:00',
    'Remove: baz:amd64 (3.0)',
    'End-Date: 2026-12-16  11:00:02',
  ].join('\n'));
  assert.equal(entries.length, 2);
  assert.equal(entries[0].changes[0].kind, 'Remove');
  assert.equal(JSON.stringify(entries).includes('secret-token'), false);
  assert.equal(entries[1].changes[0].packages.length, 2);
});

test('summarize, filter, sort, old kernels', () => {
  const pkgs = core.parseDpkgQuery(DPKG);
  const manual = new Set(['apt', 'hello']), auto = new Set(['dpkg']), held = new Set(['hello']);
  const s = core.summarize(pkgs, manual, auto, held);
  assert.equal(s.installedCount, 3);
  assert.equal(s.residualCount, 1);
  assert.equal(s.manualCount, 2);
  assert.equal(core.filterPackages(pkgs, { mark: 'held', held }).length, 1);
  assert.equal(core.filterPackages(pkgs, { query: 'HELLO' }).length, 1);
  assert.equal(core.sortPackages(pkgs, 'size-desc')[0].name, 'dpkg');
  const kernels = core.oldKernels([
    { name: 'linux-image-6.8.0-31-generic', installed: true, version: '1', sizeBytes: 10 },
    { name: 'linux-image-6.8.0-40-generic', installed: true, version: '2', sizeBytes: 10 },
    { name: 'linux-image-generic', installed: true, version: '3', sizeBytes: 10 },
  ], '6.8.0-40-generic');
  assert.deepEqual(kernels.map(k => k.name), ['linux-image-6.8.0-31-generic']);
});

/* ---------- plans: the safety core ---------- */
const known = new Map(core.parseDpkgQuery(DPKG).map(p => [p.name, p]));

test('plan validation: exact argv, no shell, fail closed', () => {
  const plan = core.validatePlanRequest('install', ['hello'], known);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.argv.slice(0, 3), ['apt-get', 'install', '-y']);
  assert.equal(plan.argv[plan.argv.length - 1], 'hello');
  assert.match(plan.command, /^pkexec apt-get install -y /);
  assert.equal(core.validatePlanRequest('rm-rf', ['hello'], known).ok, false);
  assert.equal(core.validatePlanRequest('install', [], known).ok, false);
  assert.equal(core.validatePlanRequest('install', 'hello', known).ok, false);
  assert.equal(core.validatePlanRequest('install', ['hello;id'], known).ok, false);
  assert.equal(core.validatePlanRequest('install', Array(51).fill('hello'), known).ok, false);
  assert.equal(core.validatePlanRequest('upgrade', ['hello'], known).ok, false);
  assert.equal(core.validatePlanRequest('upgrade', [], known).ok, true);
  assert.equal(core.validatePlanRequest('cache-clean', null, known).ok, true);
  // duplicates collapse
  assert.deepEqual(core.validatePlanRequest('hold', ['hello', 'hello'], known).packages, ['hello']);
});

test('protected and essential packages cannot be removed or purged', () => {
  for (const name of ['apt', 'dpkg']) {
    assert.equal(core.validatePlanRequest('remove', [name], known).ok, false, name);
    assert.equal(core.validatePlanRequest('purge', [name], known).ok, false, name);
  }
  assert.equal(core.validatePlanRequest('remove', ['notinstalled'], known).ok, false);
  assert.equal(core.validatePlanRequest('remove', ['hello'], known).ok, true);
  assert.equal(core.isProtected({ name: 'anything', essential: true }), true);
  assert.equal(core.isProtected({ name: 'anything', priority: 'required' }), true);
  assert.equal(core.isProtected(null), true);
});

test('residual purge only for residual packages', () => {
  assert.equal(core.validatePlanRequest('residual-purge', ['oldpkg'], known).ok, true);
  assert.equal(core.validatePlanRequest('residual-purge', ['hello'], known).ok, false);
});

test('simulation argv and blocking', () => {
  const plan = core.validatePlanRequest('remove', ['hello'], known);
  assert.deepEqual(core.simulationArgv(plan),
    ['apt-get', '--simulate', 'remove', '--', 'hello']);
  assert.equal(core.simulationArgv(core.validatePlanRequest('hold', ['hello'], known)), null);
  const evilSim = core.parseSimulation('Remv apt [2.8]\n0 upgraded, 0 newly installed, 1 to remove and 0 not upgraded.');
  assert.equal(core.simulationBlocksPlan(plan, evilSim, known), true);
  const warnings = core.planWarnings(plan, evilSim, known);
  assert.ok(warnings.some(w => w.includes('protected')));
  const autoPlan = core.validatePlanRequest('autoremove', [], known);
  const autoSim = core.parseSimulation('Remv hello [2.10]\n0 upgraded, 0 newly installed, 1 to remove and 0 not upgraded.');
  assert.equal(core.planWarnings(autoPlan, autoSim, known)
    .some(w => w.includes('additional')), false, 'orphans are the plan, not extras');
  const purgePlan = core.validatePlanRequest('purge', ['hello'], known);
  assert.ok(core.planWarnings(purgePlan, null, known).some(w => w.includes('configuration')));
});

test('shell quoting is preview-only and safe', () => {
  assert.equal(core.shellQuote('apt'), 'apt');
  assert.equal(core.shellQuote('a b'), "'a b'");
  assert.equal(core.shellQuote("a'b"), "'a'\\''b'");
  assert.equal(core.commandPreview(['apt-get', 'clean'], false), 'apt-get clean');
});

test('escapeHtml and formatBytes', () => {
  assert.equal(core.escapeHtml('<img src=x onerror="1">'),
    '&lt;img src=x onerror=&quot;1&quot;&gt;');
  assert.equal(core.formatBytes(0), '0 B');
  assert.equal(core.formatBytes(1536), '1.5 KB');
  assert.equal(core.formatBytes(-5), '0 B');
  assert.equal(core.formatBytes(NaN), '0 B');
});

/* ---------- stress ---------- */
test('stress: 60000 packages parse, filter, sort quickly', () => {
  const lines = [];
  for (let i = 0; i < 60000; i++)
    lines.push(`pkg${i}\t1.${i % 10}\tamd64\t${i % 5000}\tii \tlibs\toptional\tno\tpackage number ${i}`);
  const t0 = Date.now();
  const pkgs = core.parseDpkgQuery(lines.join('\n'));
  assert.equal(pkgs.length, 60000);
  const filtered = core.filterPackages(pkgs, { query: 'pkg599' });
  assert.ok(filtered.length > 0);
  const sorted = core.sortPackages(pkgs, 'size-desc');
  assert.ok(sorted[0].sizeBytes >= sorted[sorted.length - 1].sizeBytes);
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 5000, `stress took ${elapsed} ms`);
});

test('stress: hostile mega-input does not hang parsers', () => {
  const junk = ('x'.repeat(500) + '\t'.repeat(50) + '\n').repeat(20000);
  const t0 = Date.now();
  core.parseDpkgQuery(junk);
  core.parseSimulation(junk);
  core.parseAptHistory(junk);
  core.parseSearchResults(junk);
  assert.ok(Date.now() - t0 < 5000);
});

/* ---------- static security and accessibility checks ---------- */
test('main process hardening is present', () => {
  const main = read('main.js');
  for (const needle of ['contextIsolation: true', 'sandbox: true', 'nodeIntegration: false',
      'requestSingleInstanceLock', 'setWindowOpenHandler', 'will-navigate',
      'PLAN_TTL_MS', 'pkexec', 'senderIsOurs'])
    assert.ok(main.includes(needle), needle);
  assert.equal(/shell:\s*true/.test(main), false, 'no shell execution');
  assert.equal(/spawn\(['"]sudo/.test(main), false, 'never spawns sudo');
  assert.equal(/exec\(/.test(main), false, 'no exec() string commands');
});

test('renderer never injects HTML and has no Node access', () => {
  const app = read('app.js');
  assert.equal(app.includes('innerHTML'), false);
  assert.equal(app.includes('require('), false);
  assert.equal(app.includes('eval('), false);
  const preload = read('preload.js');
  assert.ok(preload.includes('contextBridge'));
  assert.equal(/exposeInMainWorld\([^,]+,\s*ipcRenderer\)/.test(preload), false);
});

test('interface: accessibility, motion, overflow guards', () => {
  const html = read('index.html'), css = read('style.css');
  assert.match(html, /lang="en"/);
  assert.match(html, /aria-label="Toggle menu"/);
  assert.match(html, /Content-Security-Policy/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /body\.reduced-motion/);
  assert.match(css, /focus-visible/);
  assert.match(css, /overflow-wrap:anywhere/);
  assert.match(css, /min-height:44px/);
  assert.match(css, /@media \(max-width:900px\)/);
});

test('brand, license, and copy rules', () => {
  const license = read('LICENSE');
  assert.match(license, /A\.R\.J Proprietary License/);
  assert.equal(/MIT License/.test(license), false);
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.author, 'A.R.J');
  assert.equal(pkg.build.linux.target.length, 2);
  const guide = read('GUIDE.md');
  for (const needle of ['Safety model', 'Cleanup', 'Troubleshooting', 'Limitations', 'Pro and sponsor'])
    assert.ok(guide.includes(needle), needle);
  // No competitor product names in user-facing copy.
  const copy = [read('README.md'), guide, read('app.js')].join('\n').toLowerCase();
  for (const name of ['synaptic', 'gnome software', 'discover', 'aptitude', 'bleachbit', 'stacer'])
    assert.equal(copy.includes(name), false, name);
});

test('guide.js mirrors GUIDE.md sections', () => {
  const guideJs = read('guide.js');
  const sections = JSON.parse(guideJs.slice(guideJs.indexOf('=') + 1).trim().replace(/;$/, ''));
  const mdSections = [...read('GUIDE.md').matchAll(/^## (.+)$/gm)].map(m => m[1]);
  assert.deepEqual(sections.map(s => s.title), mdSections);
});

test('icon files exist with expected sizes', () => {
  for (const [name, size] of [['icon-1024.png', 1024], ['icon-512.png', 512],
      ['icon-192.png', 192], ['apple-touch-icon.png', 180], ['icon-maskable-512.png', 512]]) {
    const buf = fs.readFileSync(path.join(root, name));
    assert.equal(buf.readUInt32BE(16), size, name);
    assert.equal(buf.readUInt32BE(20), size, name);
  }
  assert.ok(fs.existsSync(path.join(root, 'icon-contact-sheet.png')));
  assert.ok(fs.existsSync(path.join(root, 'icon.svg')) || fs.existsSync(path.join(root, 'tools/make-icon.py')));
});
