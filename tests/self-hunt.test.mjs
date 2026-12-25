import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
const require = createRequire(import.meta.url);
const root = path.join(import.meta.dirname, '..');
const core = require('../core.js');
const { runChild } = require('../run-child.js');
const { killChildrenAndWait } = require('../back-law.js');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

/* Self bug-hunt before reviewer (2026-12-24). */

const known = new Map([
  ['apt', { name: 'apt', installed: true, priority: 'important' }],
  ['hello', { name: 'hello', installed: true }],
  ['oldpkg', { name: 'oldpkg', installed: false, residualConfig: true }],
]);

test('install simulation removing a protected package is blocked (guide promise)', () => {
  const plan = core.validatePlanRequest('install', ['hello'], known);
  const sim = core.parseSimulation(
    'Remv apt [2.8]\nInst hello (2.10 Ubuntu:24.04 [amd64])\n' +
    '0 upgraded, 1 newly installed, 1 to remove and 0 not upgraded.');
  assert.equal(core.simulationBlocksPlan(plan, sim, known), true);
});

test('arch-qualified simulation names still match protected records', () => {
  const plan = core.validatePlanRequest('remove', ['hello'], known);
  const sim = core.parseSimulation(
    'Remv apt:amd64 [2.8]\n0 upgraded, 0 newly installed, 1 to remove and 0 not upgraded.');
  assert.equal(core.simulationBlocksPlan(plan, sim, known), true);
  const warnings = core.planWarnings(plan, sim, known);
  assert.ok(warnings.some(w => w.includes('protected package(s): apt:amd64')));
});

test('prototype-chain action names fail closed instead of throwing', () => {
  for (const action of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 42, null]) {
    const r = core.validatePlanRequest(action, [], known);
    assert.equal(r.ok, false, String(action));
  }
});

test('residual purge cap covers realistic residual counts, still bounded', () => {
  const many = new Map(); const names = [];
  for (let i = 0; i < 250; i++) {
    const n = 'res' + i; names.push(n);
    many.set(n, { name: n, installed: false, residualConfig: true });
  }
  assert.equal(core.validatePlanRequest('residual-purge', names, many).ok, true);
  assert.equal(core.validatePlanRequest('residual-purge',
    Array(2001).fill('res0'), many).ok, false);
});

test('state checks fail before the administrator prompt', () => {
  assert.equal(core.validatePlanRequest('hold', ['nosuchpkg'], known).ok, false);
  assert.equal(core.validatePlanRequest('mark-auto', ['oldpkg'], known).ok, false);
  assert.equal(core.validatePlanRequest('upgrade-one', ['nosuchpkg'], known).ok, false);
  assert.equal(core.validatePlanRequest('remove', ['oldpkg'], known).ok, false,
    'residual-only package cannot be "removed"');
  assert.equal(core.validatePlanRequest('purge', ['oldpkg'], known).ok, true,
    'purging residual configuration stays allowed');
  assert.equal(core.validatePlanRequest('hold', ['hello'], known).ok, true);
});

test('old kernels: exact running-release match only', () => {
  const pkgs = [
    { name: 'linux-image-6.8.0-31-generic', installed: true, version: '1', sizeBytes: 1 },
    { name: 'linux-image-6.8.0-31-generic-64k', installed: true, version: '1', sizeBytes: 1 },
    { name: 'linux-image-6.8.0-40-generic', installed: true, version: '1', sizeBytes: 1 },
  ];
  const old = core.oldKernels(pkgs, '6.8.0-31-generic').map(k => k.name);
  assert.deepEqual(old, ['linux-image-6.8.0-31-generic-64k', 'linux-image-6.8.0-40-generic']);
  assert.equal(core.oldKernels(pkgs, '').length, 3, 'empty release hides nothing');
});

test('verification checks every package but caps the reported failures', () => {
  const names = Array.from({ length: 100 }, (_, i) => 'pkg' + i);
  const state = { packages: names.map(name => ({ name, installed: true })) };
  const r = core.verifyPlanOutcome({ action: 'remove', packages: names }, null, state);
  assert.equal(r.verified, false);
  assert.equal(r.checked, 100);
  assert.ok(r.failures.length <= 21);
  assert.match(r.failures[r.failures.length - 1], /and \d+ more/);
});

test('runChild caps output exactly and flags truncation on the crossing chunk', async () => {
  const r = await runChild(process.execPath,
    ['-e', 'process.stdout.write("x".repeat(5000)); process.stderr.write("y".repeat(5000));'],
    { timeoutMs: 10000, maxOut: 1000, maxErr: 100 });
  assert.equal(r.out.length, 1000);
  assert.equal(r.err.length, 100);
  assert.equal(r.truncated, true);
  assert.equal(r.errTruncated, true);
  const exact = await runChild(process.execPath,
    ['-e', 'process.stdout.write("x".repeat(1000));'],
    { timeoutMs: 10000, maxOut: 1000 });
  assert.equal(exact.truncated, false);
});

test('runChild timeout sends SIGTERM before SIGKILL', async () => {
  const started = Date.now();
  const r = await runChild(process.execPath, ['-e',
    "process.on('SIGTERM', () => { console.log('got-term'); process.exit(0); });" +
    'setTimeout(() => {}, 10000);'], { timeoutMs: 600 });
  assert.equal(r.timedOut, true);
  assert.match(r.out, /got-term/);
  assert.ok(Date.now() - started < 4000);
});

test('runChild timeout still SIGKILLs a SIGTERM-ignoring tree', async () => {
  const started = Date.now();
  const r = await runChild(process.execPath, ['-e',
    "process.on('SIGTERM', () => {}); setTimeout(() => {}, 10000);"],
    { timeoutMs: 600 });
  assert.equal(r.timedOut, true);
  assert.equal(r.code, -1);
  assert.ok(Date.now() - started < 6000, 'settled after the kill grace, not hung');
});

test('killChildrenAndWait does not wait on signal-killed children', async () => {
  const dead = new EventEmitter();
  dead.pid = 999999; dead.exitCode = null; dead.signalCode = 'SIGKILL';
  dead.kill = () => { throw new Error('must not signal a dead child'); };
  const started = Date.now();
  await killChildrenAndWait(new Set([dead]));
  assert.ok(Date.now() - started < 500, 'no full term+kill timeout for a dead child');
});

test('main: exact sender, re-simulation, atomic export, truncation honesty', () => {
  const main = read('main.js');
  assert.match(main, /event\.senderFrame\.url === INDEX_URL/);
  assert.doesNotMatch(main, /endsWith\('\/index\.html'\)/);
  assert.match(main, /isTrustedSender: senderIsOurs/);
  assert.match(main, /\$\{binary:Package\}/);
  assert.match(main, /queryOk: query\.code === 0 && !query\.truncated/);
  assert.match(main, /The simulation output was too large to read completely, so no plan was created/);
  assert.match(main, /stateGeneration\+\+/);
  assert.match(main, /Re-simulate immediately before running/);
  assert.match(main, /fsp\.rename\(tmpPath, choice\.filePath\)/);
  assert.match(main, /readTextTail\(HISTORY_FILE/);
  assert.match(main, /will-attach-webview/);
  assert.match(main, /setPermissionCheckHandler/);
});

test('renderer: focus/scroll preservation, modal lock, clipboard honesty', () => {
  const app = read('app.js');
  assert.match(app, /pendingFocus = 'filter'/);
  assert.match(app, /restoreFocus\(\)/);
  assert.match(app, /content\.scrollTop = scrollAtStart/);
  assert.match(app, /if \(modalLocked\) return;/);
  assert.match(app, /planRequestInFlight/);
  assert.match(app, /renderSeq/);
  // Copy failure must not close the modal (the command would be lost).
  const copyBlock = app.slice(app.indexOf('navigator.clipboard.writeText'));
  assert.ok(copyBlock.indexOf('closeModal()') < copyBlock.indexOf('catch'),
    'closeModal only on the copy-success path');
  assert.doesNotMatch(app, /viewSearchKeep/);
});

test('fresh checkout: lockfile version in sync, scanner build documented', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.match(pkg.scripts['build:scanner'], /cargo build --release/);
  assert.match(read('README.md'), /npm run build:scanner/);
  const ignore = read('.gitignore');
  for (const entry of ['node_modules/', 'dist/', 'release/', 'bin/', '*.AppImage', '*.deb'])
    assert.ok(ignore.includes(entry), entry);
});

/* MiniMax claim verification 2026-12-24: B1-B4 described import/merge/
   package-editor features this app does not have, and an export false
   success that the code does not produce. These pins keep that true:
   if such a feature is ever added, the pin fails and the new feature
   must bring its own validate-then-commit / dirty-form tests. */

test('no import or merge surface exists to overwrite or duplicate state (B1/B4)', () => {
  const preload = read('preload.js');
  const channels = [...preload.matchAll(/invoke\('([^']+)'/g)].map(m => m[1]);
  assert.ok(channels.length > 0);
  for (const ch of channels)
    assert.doesNotMatch(ch, /import|merge/i, `unexpected data-entry channel ${ch}`);
  const main = read('main.js');
  const handled = [...main.matchAll(/handle\('([^']+)'/g)].map(m => m[1]);
  for (const ch of handled)
    assert.doesNotMatch(ch, /import|merge/i, `unexpected data-entry handler ${ch}`);
  // The only persisted renderer state is the two display preferences.
  const app = read('app.js');
  assert.deepEqual([...app.matchAll(/localStorage\.setItem\('([^']+)'/g)].map(m => m[1]),
    ['packageforge-prefs']);
});

test('export success is gated on the completed write; cancel/failure report honestly (B2)', () => {
  const main = read('main.js');
  const fn = main.slice(main.indexOf('async function exportReport()'),
    main.indexOf('/* ---- window and IPC ---- */'));
  const cancelAt = fn.indexOf("if (choice.canceled || !choice.filePath) return { ok: false");
  const writeAt = fn.indexOf('await fsp.writeFile(tmpPath');
  const renameAt = fn.indexOf('await fsp.rename(tmpPath, choice.filePath)');
  const failAt = fn.indexOf("return { ok: false, error: `Export failed:");
  const okAt = fn.indexOf('return { ok: true, path: choice.filePath }');
  assert.ok(cancelAt > -1 && cancelAt < writeAt, 'cancel returns before any write');
  assert.ok(writeAt > -1 && writeAt < renameAt, 'temp write precedes rename');
  assert.ok(failAt > renameAt, 'write/rename failure returns ok:false');
  assert.ok(okAt > failAt, 'ok:true only after write and rename succeed');
  assert.equal((fn.match(/ok: true/g) || []).length, 1, 'exactly one success return');
  // Renderer toast follows the result, never assumes success.
  assert.match(read('app.js'),
    /toast\(r\.ok \? `Report saved to \$\{r\.path\}` : r\.error\)/);
});

test('no editable package editor or dirty form exists; Escape only cancels (B3)', () => {
  const app = read('app.js');
  // Every input the renderer creates is a search filter or a checkbox
  // (plan confirmation / display preference); there is no text editor
  // whose unsaved edits Escape or Back could silently drop.
  const types = [...new Set([...app.matchAll(/\.type = '(\w+)'/g)].map(m => m[1]))].sort();
  assert.deepEqual(types, ['button', 'checkbox', 'search']);
  assert.doesNotMatch(app, /el\('textarea'\)|contentEditable/);
  const html = read('index.html');
  assert.deepEqual([...html.matchAll(/<input type="(\w+)"/g)].map(m => m[1]),
    ['checkbox', 'checkbox']);
  // Preferences persist immediately on change, so they are never dirty.
  assert.match(app, /reduceMotion\.addEventListener\('change', applyPrefs\)/);
  assert.match(app, /largeText\.addEventListener\('change', applyPrefs\)/);
  // A running plan locks the modal against Escape/backdrop dismissal.
  assert.match(app, /function closeModal\(\) \{\n  if \(modalLocked\) return;/);
});

test('CHANGELOG latest entry matches the shipped version everywhere', () => {
  const version = JSON.parse(read('package.json')).version;
  assert.equal(read('CHANGELOG.md').match(/^## (\S+)/m)[1], version);
  assert.match(read('README.md'), new RegExp(`^## Version ${version.replaceAll('.', '\\.')} `, 'm'));
  assert.ok(read('RELEASE_NOTES.md').startsWith(`# PackageForge ${version}\n`));
});
